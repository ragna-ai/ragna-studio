import { and, asc, eq, inArray } from 'drizzle-orm';
import { db } from '../db';
import { AgentLockedError } from '../errors';
import type { KnowledgeFile, NewKnowledgeFile } from '../schema';
import { agent, agentKnowledgeBase, knowledgeFile } from '../schema';
import { knowledgeBaseIdsOfAgent } from './knowledge-base.repo';

export type { KnowledgeFile, KnowledgeFileStatus, NewKnowledgeFile } from '../schema';

type KnowledgeFileTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** A new file as callers know it: they name the agent, the repository finds its knowledge base. */
export type NewAgentKnowledgeFile = Omit<NewKnowledgeFile, 'knowledgeBaseId' | 'workspaceId'> & {
  agentId: string;
};

export type KnowledgeFileWithAgentId = KnowledgeFile & { agentId: string };

/**
 * Runs a knowledge file write while the agent is unlocked. The shared row lock conflicts with the
 * exclusive one a lock takes, so a write can't slip in after a lock read the file list.
 */
async function withUnlockedAgent<Result>(
  agentId: string,
  write: (tx: KnowledgeFileTransaction) => Promise<Result>,
): Promise<Result> {
  return db.transaction(async (tx) => {
    const [agentRow] = await tx
      .select({ lockedVersionId: agent.lockedVersionId })
      .from(agent)
      .where(eq(agent.id, agentId))
      .for('share');
    if (agentRow?.lockedVersionId) throw new AgentLockedError();
    return write(tx);
  });
}

// Every record of one batch belongs to the same agent: they come from one upload.
export async function createKnowledgeFiles(
  records: NewAgentKnowledgeFile[],
): Promise<KnowledgeFile[]> {
  const [firstRecord] = records;
  if (!firstRecord) {
    return [];
  }

  return withUnlockedAgent(firstRecord.agentId, async (tx) => {
    const [link] = await tx
      .select({
        workspaceId: agentKnowledgeBase.workspaceId,
        knowledgeBaseId: agentKnowledgeBase.knowledgeBaseId,
      })
      .from(agentKnowledgeBase)
      .where(eq(agentKnowledgeBase.agentId, firstRecord.agentId));
    if (!link) {
      throw new Error(`Agent ${firstRecord.agentId} has no knowledge base`);
    }

    const values = records.map(({ agentId: _agentId, ...fields }) => ({ ...fields, ...link }));
    return tx.insert(knowledgeFile).values(values).returning();
  });
}

export async function getKnowledgeFilesByAgentId({
  agentId,
}: {
  agentId: string;
}): Promise<KnowledgeFile[]> {
  return db
    .select()
    .from(knowledgeFile)
    .where(inArray(knowledgeFile.knowledgeBaseId, knowledgeBaseIdsOfAgent(db, agentId)))
    .orderBy(asc(knowledgeFile.createdAt));
}

// Callers already resolved the agent via `getAgentByIdAndWorkspaceId`; this confirms the file belongs to it.
export async function getKnowledgeFileByIdAndAgentId({
  id,
  agentId,
}: {
  id: string;
  agentId: string;
}): Promise<KnowledgeFile | null> {
  const [found] = await db
    .select()
    .from(knowledgeFile)
    .where(
      and(
        eq(knowledgeFile.id, id),
        inArray(knowledgeFile.knowledgeBaseId, knowledgeBaseIdsOfAgent(db, agentId)),
      ),
    );

  return found ?? null;
}

// Plain lookup by id, no ownership scoping. Used by the extraction worker,
// which only ever receives a trusted `documentId` from its own job data.
export async function getKnowledgeFileById({
  id,
}: {
  id: string;
}): Promise<KnowledgeFileWithAgentId | null> {
  const [found] = await db
    .select({ file: knowledgeFile, agentId: agentKnowledgeBase.agentId })
    .from(knowledgeFile)
    .innerJoin(
      agentKnowledgeBase,
      eq(agentKnowledgeBase.knowledgeBaseId, knowledgeFile.knowledgeBaseId),
    )
    .where(eq(knowledgeFile.id, id));

  return found ? { ...found.file, agentId: found.agentId } : null;
}

type UpdateKnowledgeFileFields = Partial<
  Pick<
    NewKnowledgeFile,
    | 'name'
    | 'storageKey'
    | 'mimeType'
    | 'fileSize'
    | 'status'
    | 'extractedText'
    | 'isTruncated'
    | 'errorMessage'
  >
>;

// `agentId` is always required in the WHERE clause, even though every caller
// has already loaded the row once to check ownership, so a mistaken id from
// one agent can never overwrite a file belonging to another.
// Not guarded by the agent lock: the extraction worker writes status through it.
export async function updateKnowledgeFile({
  id,
  agentId,
  ...fields
}: {
  id: string;
  agentId: string;
} & UpdateKnowledgeFileFields): Promise<KnowledgeFile | null> {
  const [updated] = await db
    .update(knowledgeFile)
    .set(fields)
    .where(
      and(
        eq(knowledgeFile.id, id),
        inArray(knowledgeFile.knowledgeBaseId, knowledgeBaseIdsOfAgent(db, agentId)),
      ),
    )
    .returning();

  return updated ?? null;
}

/** Same as `updateKnowledgeFile`, for a user's replace or retry: refused on a locked agent. */
export async function updateKnowledgeFileWhileUnlocked({
  id,
  agentId,
  ...fields
}: {
  id: string;
  agentId: string;
} & UpdateKnowledgeFileFields): Promise<KnowledgeFile | null> {
  return withUnlockedAgent(agentId, async (tx) => {
    const [updated] = await tx
      .update(knowledgeFile)
      .set(fields)
      .where(
        and(
          eq(knowledgeFile.id, id),
          inArray(knowledgeFile.knowledgeBaseId, knowledgeBaseIdsOfAgent(tx, agentId)),
        ),
      )
      .returning();

    return updated ?? null;
  });
}

export async function deleteKnowledgeFileById({
  id,
  agentId,
}: {
  id: string;
  agentId: string;
}): Promise<void> {
  await withUnlockedAgent(agentId, async (tx) => {
    await tx
      .delete(knowledgeFile)
      .where(
        and(
          eq(knowledgeFile.id, id),
          inArray(knowledgeFile.knowledgeBaseId, knowledgeBaseIdsOfAgent(tx, agentId)),
        ),
      );
  });
}

export type KnowledgeFileForPrompt = { name: string; extractedText: string };

// Lean query for prompt assembly: only `ready` files, oldest first, only
// the two fields `buildAgentInstructions()` renders. The extraction worker
// reuses this same query to compute the agent's other ready files' total
// text length for the per-agent budget check, since it's the same set of
// rows either way.
export async function getReadyKnowledgeFilesForPrompt({
  agentId,
}: {
  agentId: string;
}): Promise<KnowledgeFileForPrompt[]> {
  const rows = await db
    .select({ name: knowledgeFile.name, extractedText: knowledgeFile.extractedText })
    .from(knowledgeFile)
    .where(
      and(
        inArray(knowledgeFile.knowledgeBaseId, knowledgeBaseIdsOfAgent(db, agentId)),
        eq(knowledgeFile.status, 'ready'),
      ),
    )
    .orderBy(asc(knowledgeFile.createdAt));

  return rows
    .filter((row): row is { name: string; extractedText: string } => row.extractedText !== null)
    .map((row) => ({ name: row.name, extractedText: row.extractedText }));
}
