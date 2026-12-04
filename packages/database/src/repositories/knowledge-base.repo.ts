import { and, eq, inArray } from 'drizzle-orm';
import { db } from '../db';
import type { KnowledgeBase, KnowledgeIndexVersion } from '../schema';
import { agentKnowledgeBase, knowledgeBase } from '../schema';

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

/** Deletes the agent's knowledge base. Its files and chunks cascade. Runs inside the agent's transaction. */
export async function deleteKnowledgeBaseOfAgent(
  tx: KnowledgeBaseTransaction,
  { agentId, workspaceId }: AgentKnowledgeBaseScope,
): Promise<void> {
  const agentKnowledgeBaseIds = tx
    .select({ id: agentKnowledgeBase.knowledgeBaseId })
    .from(agentKnowledgeBase)
    .where(
      and(eq(agentKnowledgeBase.agentId, agentId), eq(agentKnowledgeBase.workspaceId, workspaceId)),
    );

  await tx.delete(knowledgeBase).where(inArray(knowledgeBase.id, agentKnowledgeBaseIds));
}

/** The version search reads. Null before the first migration has run. */
export async function getActiveKnowledgeIndexVersion(): Promise<KnowledgeIndexVersion | null> {
  const active = await db.query.knowledgeIndexVersion.findFirst({ where: { state: 'active' } });
  return active ?? null;
}
