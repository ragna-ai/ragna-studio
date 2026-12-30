import { and, eq, inArray, ne } from 'drizzle-orm';
import { db } from '../db';
import { insertOutboxJobs } from './job-outbox.repo';
import type { OutboxJob } from './job-outbox.repo';
import type { KnowledgeBase, KnowledgeIndexVersion } from '../schema';
import {
  agentKnowledgeBase,
  knowledgeBase,
  knowledgeChunk,
  knowledgeFile,
  knowledgeIndexVersion,
  workspace,
} from '../schema';

export type { KnowledgeBase, KnowledgeIndexVersion } from '../schema';

export type KnowledgeBaseTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

type KnowledgeBaseExecutor = typeof db | KnowledgeBaseTransaction;

/** Subquery of the knowledge base ids an agent owns, for `inArray` filters on files and chunks. */
export function knowledgeBaseIdsOfAgent(executor: KnowledgeBaseExecutor, agentId: string) {
  return executor
    .select({ id: agentKnowledgeBase.knowledgeBaseId })
    .from(agentKnowledgeBase)
    .where(eq(agentKnowledgeBase.agentId, agentId));
}

/** The part of a deleted file a `remove` job needs. */
export interface KnowledgeFileRemoval {
  id: string;
  knowledgeBaseId: string;
}

export interface AgentKnowledgeBaseScope {
  agentId: string;
  workspaceId: string;
}

export interface CreateAgentKnowledgeBaseInput extends AgentKnowledgeBaseScope {
  name: string;
}

/** Creates the knowledge base of a new agent and links them. Runs inside the agent's transaction. */
export async function createKnowledgeBaseForAgent(
  tx: KnowledgeBaseTransaction,
  { agentId, workspaceId, name }: CreateAgentKnowledgeBaseInput,
): Promise<KnowledgeBase> {
  const [createdBase] = await tx.insert(knowledgeBase).values({ workspaceId, name }).returning();
  if (!createdBase) {
    throw new Error('Failed to create knowledge base');
  }

  await tx
    .insert(agentKnowledgeBase)
    .values({ workspaceId, agentId, knowledgeBaseId: createdBase.id });

  return createdBase;
}

/**
 * Deletes the agent's knowledge base. Its files and chunks cascade, so each file first gets a
 * `remove` outbox entry that outlives them. Runs inside the agent's transaction.
 */
export async function deleteKnowledgeBaseOfAgent(
  tx: KnowledgeBaseTransaction,
  { agentId, workspaceId }: AgentKnowledgeBaseScope,
  toRemoveJob: (file: KnowledgeFileRemoval) => OutboxJob,
): Promise<void> {
  const agentKnowledgeBaseIds = tx
    .select({ id: agentKnowledgeBase.knowledgeBaseId })
    .from(agentKnowledgeBase)
    .where(
      and(eq(agentKnowledgeBase.agentId, agentId), eq(agentKnowledgeBase.workspaceId, workspaceId)),
    );

  const files = await tx
    .select({ id: knowledgeFile.id, knowledgeBaseId: knowledgeFile.knowledgeBaseId })
    .from(knowledgeFile)
    .where(inArray(knowledgeFile.knowledgeBaseId, agentKnowledgeBaseIds));
  await insertOutboxJobs(tx, files.map(toRemoveJob));

  await tx.delete(knowledgeBase).where(inArray(knowledgeBase.id, agentKnowledgeBaseIds));
}

export interface KnowledgeBaseWithOrganizationId {
  id: string;
  organizationId: string;
}

/** Every knowledge base with the organization that picks its engine. For the reconcile run. */
export async function listKnowledgeBasesWithOrganizationId(): Promise<
  KnowledgeBaseWithOrganizationId[]
> {
  return db
    .select({ id: knowledgeBase.id, organizationId: workspace.organizationId })
    .from(knowledgeBase)
    .innerJoin(workspace, eq(workspace.id, knowledgeBase.workspaceId));
}

/** The version search reads. Null before the first migration has run. */
export async function getActiveKnowledgeIndexVersion(): Promise<KnowledgeIndexVersion | null> {
  const active = await db.query.knowledgeIndexVersion.findFirst({ where: { state: 'active' } });
  return active ?? null;
}

/**
 * Returns the index version with this id. A missing one is created: `active` when search has no
 * version yet (first install), `target` while another version is active.
 */
export async function ensureKnowledgeIndexVersion(id: string): Promise<KnowledgeIndexVersion> {
  const existing = await db.query.knowledgeIndexVersion.findFirst({ where: { id } });
  if (existing) return existing;

  const active = await getActiveKnowledgeIndexVersion();
  await db
    .insert(knowledgeIndexVersion)
    .values({ id, state: active ? 'target' : 'active' })
    .onConflictDoNothing();

  const created = await db.query.knowledgeIndexVersion.findFirst({ where: { id } });
  if (!created) throw new Error(`Failed to create knowledge index version ${id}`);
  return created;
}

/** The version being built beside the active one, or null outside a switch. */
export async function getTargetKnowledgeIndexVersion(): Promise<KnowledgeIndexVersion | null> {
  const target = await db.query.knowledgeIndexVersion.findFirst({ where: { state: 'target' } });
  return target ?? null;
}

/** Makes the target version active. The old active version is retired and its chunks deleted. */
export async function promoteTargetKnowledgeIndexVersion(): Promise<void> {
  await db.transaction(async (tx) => {
    const target = await tx.query.knowledgeIndexVersion.findFirst({ where: { state: 'target' } });
    if (!target) throw new Error('There is no target knowledge index version to promote');

    const active = await tx.query.knowledgeIndexVersion.findFirst({ where: { state: 'active' } });
    if (active) {
      await tx
        .update(knowledgeIndexVersion)
        .set({ state: 'retired' })
        .where(eq(knowledgeIndexVersion.id, active.id));
      await tx.delete(knowledgeChunk).where(eq(knowledgeChunk.indexVersion, active.id));
    }

    await tx
      .update(knowledgeIndexVersion)
      .set({ state: 'active' })
      .where(eq(knowledgeIndexVersion.id, target.id));
  });
}

/** Retires every target version except this one and deletes its chunks. For a profile changed twice. */
export async function retireStaleTargetKnowledgeIndexVersions(keepId: string): Promise<string[]> {
  return db.transaction(async (tx) => {
    const stale = await tx
      .update(knowledgeIndexVersion)
      .set({ state: 'retired' })
      .where(and(eq(knowledgeIndexVersion.state, 'target'), ne(knowledgeIndexVersion.id, keepId)))
      .returning({ id: knowledgeIndexVersion.id });
    const staleIds = stale.map((version) => version.id);
    if (staleIds.length > 0) {
      await tx.delete(knowledgeChunk).where(inArray(knowledgeChunk.indexVersion, staleIds));
    }
    return staleIds;
  });
}
