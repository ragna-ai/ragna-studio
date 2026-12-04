import { and, asc, eq, inArray, ne, sql } from 'drizzle-orm';
import { db } from '../db';
import { AgentLockedError } from '../errors';
import type { KnowledgeFile, NewKnowledgeFile } from '../schema';
import { agent, agentKnowledgeBase, knowledgeFile, workspace } from '../schema';
import { knowledgeBaseIdsOfAgent } from './knowledge-base.repo';
import { insertKnowledgeOutboxEntries } from './knowledge-outbox.repo';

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
// Each file gets its `ingest` outbox entry in the same transaction.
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
    const created = await tx.insert(knowledgeFile).values(values).returning();
    await insertKnowledgeOutboxEntries(
      tx,
      created.map((file) => ({
        kind: 'ingest' as const,
        fileId: file.id,
        knowledgeBaseId: file.knowledgeBaseId,
      })),
    );
    return created;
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

type UpdateKnowledgeFileFields = Pick<NewKnowledgeFile, 'name'>;

/** Renames a file for a user: refused on a locked agent. */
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

/** Deletes the row and writes the `remove` outbox entry for its engine index in the same transaction. */
export async function deleteKnowledgeFileById({
  id,
  agentId,
}: {
  id: string;
  agentId: string;
}): Promise<void> {
  await withUnlockedAgent(agentId, async (tx) => {
    const deleted = await tx
      .delete(knowledgeFile)
      .where(
        and(
          eq(knowledgeFile.id, id),
          inArray(knowledgeFile.knowledgeBaseId, knowledgeBaseIdsOfAgent(tx, agentId)),
        ),
      )
      .returning({ id: knowledgeFile.id, knowledgeBaseId: knowledgeFile.knowledgeBaseId });

    await insertKnowledgeOutboxEntries(
      tx,
      deleted.map((file) => ({
        kind: 'remove' as const,
        fileId: file.id,
        knowledgeBaseId: file.knowledgeBaseId,
      })),
    );
  });
}

type ReplacementFields = Partial<Pick<NewKnowledgeFile, 'storageKey' | 'mimeType' | 'fileSize'>>;

/**
 * Sends a file through ingestion again (replace or retry): back to 'pending' with any new bytes,
 * plus its `ingest` outbox entry in the same transaction. Refused on a locked agent.
 */
export async function resetKnowledgeFileForIngestion({
  id,
  agentId,
  ...replacement
}: {
  id: string;
  agentId: string;
} & ReplacementFields): Promise<KnowledgeFile | null> {
  return withUnlockedAgent(agentId, async (tx) => {
    const [updated] = await tx
      .update(knowledgeFile)
      .set({
        storageKey: replacement.storageKey,
        mimeType: replacement.mimeType,
        fileSize: replacement.fileSize,
        status: 'pending',
        errorMessage: null,
      })
      .where(
        and(
          eq(knowledgeFile.id, id),
          inArray(knowledgeFile.knowledgeBaseId, knowledgeBaseIdsOfAgent(tx, agentId)),
        ),
      )
      .returning();

    if (updated) {
      await insertKnowledgeOutboxEntries(tx, [
        { kind: 'ingest', fileId: updated.id, knowledgeBaseId: updated.knowledgeBaseId },
      ]);
    }
    return updated ?? null;
  });
}

export interface KnowledgeFileForIngestion extends KnowledgeFile {
  organizationId: string;
}

/** Plain lookup by id for the ingestion worker, with the organization that picks the engine. */
export async function getKnowledgeFileForIngestion({
  id,
}: {
  id: string;
}): Promise<KnowledgeFileForIngestion | null> {
  const [found] = await db
    .select({ file: knowledgeFile, organizationId: workspace.organizationId })
    .from(knowledgeFile)
    .innerJoin(workspace, eq(workspace.id, knowledgeFile.workspaceId))
    .where(eq(knowledgeFile.id, id));

  return found ? { ...found.file, organizationId: found.organizationId } : null;
}

/** Characters of extracted text the ready files of a knowledge base hold, not counting one file. */
export async function sumReadyKnowledgeFileChars({
  knowledgeBaseId,
  excludeFileId,
}: {
  knowledgeBaseId: string;
  excludeFileId: string;
}): Promise<number> {
  const [row] = await db
    .select({ total: sql<number>`coalesce(sum(length(${knowledgeFile.extractedText})), 0)::int` })
    .from(knowledgeFile)
    .where(
      and(
        eq(knowledgeFile.knowledgeBaseId, knowledgeBaseId),
        eq(knowledgeFile.status, 'ready'),
        ne(knowledgeFile.id, excludeFileId),
      ),
    );
  return row?.total ?? 0;
}

export interface KnowledgeFileIngestState {
  status: KnowledgeFile['status'];
  extractedText?: string | null;
  isTruncated?: boolean;
  errorMessage?: string | null;
  contentHash?: string | null;
  engine?: string | null;
  engineRef?: string | null;
}

/**
 * Writes what ingestion learned about a file, only while the file still points at the bytes that
 * were ingested. A replace that landed meanwhile keeps its 'pending' status and gets a fresh
 * `ingest` outbox entry, because the one job per file may have dropped its own. Returns false then.
 */
export async function updateKnowledgeFileIngestState({
  id,
  storageKey,
  state,
}: {
  id: string;
  storageKey: string;
  state: KnowledgeFileIngestState;
}): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [updated] = await tx
      .update(knowledgeFile)
      .set(state)
      .where(and(eq(knowledgeFile.id, id), eq(knowledgeFile.storageKey, storageKey)))
      .returning({ id: knowledgeFile.id });
    if (updated) return true;

    const [current] = await tx
      .select({ knowledgeBaseId: knowledgeFile.knowledgeBaseId })
      .from(knowledgeFile)
      .where(eq(knowledgeFile.id, id));
    if (current) {
      await insertKnowledgeOutboxEntries(tx, [
        { kind: 'ingest', fileId: id, knowledgeBaseId: current.knowledgeBaseId },
      ]);
    }
    return false;
  });
}

export interface KnowledgeBaseFileRef {
  id: string;
  knowledgeBaseId: string;
}

export async function listReadyKnowledgeFileRefs(): Promise<KnowledgeBaseFileRef[]> {
  return db
    .select({ id: knowledgeFile.id, knowledgeBaseId: knowledgeFile.knowledgeBaseId })
    .from(knowledgeFile)
    .where(eq(knowledgeFile.status, 'ready'));
}

/** The subset of these ids that still has a file row, whatever its status. */
export async function filterExistingKnowledgeFileIds({
  ids,
}: {
  ids: string[];
}): Promise<string[]> {
  if (ids.length === 0) return [];
  const rows = await db
    .select({ id: knowledgeFile.id })
    .from(knowledgeFile)
    .where(inArray(knowledgeFile.id, ids));
  return rows.map((row) => row.id);
}

/**
 * Puts files back to 'pending' and writes their `ingest` outbox entries. Clears the content hash,
 * since the engine lost the file and an unchanged-bytes shortcut would skip the re-index.
 */
export async function queueKnowledgeFilesForReingestion({
  files,
}: {
  files: KnowledgeBaseFileRef[];
}): Promise<void> {
  if (files.length === 0) return;
  await db.transaction(async (tx) => {
    await tx
      .update(knowledgeFile)
      .set({ status: 'pending', contentHash: null })
      .where(
        inArray(
          knowledgeFile.id,
          files.map((file) => file.id),
        ),
      );
    await insertKnowledgeOutboxEntries(
      tx,
      files.map((file) => ({
        kind: 'ingest' as const,
        fileId: file.id,
        knowledgeBaseId: file.knowledgeBaseId,
      })),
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
