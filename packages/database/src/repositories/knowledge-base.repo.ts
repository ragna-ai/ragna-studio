import { and, eq, inArray, ne } from 'drizzle-orm';
import { db } from '../db';
import { insertOutboxJobs, type OutboxJob } from './job-outbox.repo';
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

export function knowledgeBaseIdsOfAgent(executor: KnowledgeBaseExecutor, agentId: string) {
  return executor
    .select({ id: agentKnowledgeBase.knowledgeBaseId })
    .from(agentKnowledgeBase)
    .where(eq(agentKnowledgeBase.agentId, agentId));
}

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

/** Runs inside the agent's transaction. */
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

/** Files get a `remove` outbox entry first, since they cascade away. */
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

/** The organization picks the engine. */
export async function listKnowledgeBasesWithOrganizationId(): Promise<
  KnowledgeBaseWithOrganizationId[]
> {
  return db
    .select({ id: knowledgeBase.id, organizationId: workspace.organizationId })
    .from(knowledgeBase)
    .innerJoin(workspace, eq(workspace.id, knowledgeBase.workspaceId));
}

export async function getActiveKnowledgeIndexVersion(): Promise<KnowledgeIndexVersion | null> {
  const active = await db.query.knowledgeIndexVersion.findFirst({ where: { state: 'active' } });
  return active ?? null;
}

/** A missing one is created as `active` on first install, else as `target`. */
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

/** Null outside a switch. */
export async function getTargetKnowledgeIndexVersion(): Promise<KnowledgeIndexVersion | null> {
  const target = await db.query.knowledgeIndexVersion.findFirst({ where: { state: 'target' } });
  return target ?? null;
}

/** The old version is retired and its chunks deleted. */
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

/** For a profile changed twice. */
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
