import { and, asc, count, eq, getColumns, gt, inArray, lt, ne, notExists, sql } from 'drizzle-orm';
import { db } from '../db';
import { AgentLockedError } from '../errors';
import type { KnowledgeFile, NewKnowledgeFile } from '../schema';
import { agent, agentKnowledgeBase, knowledgeChunk, knowledgeFile, workspace } from '../schema';
import { insertOutboxJobs, type OutboxJob } from './job-outbox.repo';
import { knowledgeBaseIdsOfAgent, type KnowledgeFileRemoval } from './knowledge-base.repo';

export type { KnowledgeFile, KnowledgeFileStatus, NewKnowledgeFile } from '../schema';

type KnowledgeFileTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export type NewAgentKnowledgeFile = Omit<NewKnowledgeFile, 'knowledgeBaseId' | 'workspaceId'> & {
  agentId: string;
};

export type KnowledgeFileWithAgentId = KnowledgeFile & { agentId: string };

/** Locking an agent takes an exclusive row lock, so no write slips in after it read the file list. */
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

/** Each file gets its `ingest` outbox entry in the same transaction. */
export async function createKnowledgeFiles(
  records: NewAgentKnowledgeFile[],
  toIngestJob: (file: KnowledgeFile) => OutboxJob,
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
    await insertOutboxJobs(tx, created.map(toIngestJob));
    return created;
  });
}

export type KnowledgeFileListRow = Omit<KnowledgeFile, 'extractedText'> & { charCount: number };

// Outside the basic plane: one char for Postgres `length`, two for JS.
const SUPPLEMENTARY_CHARACTERS = '[\u{10000}-\u{10FFFF}]';

export async function getKnowledgeFilesByAgentId({
  agentId,
}: {
  agentId: string;
}): Promise<KnowledgeFileListRow[]> {
  const { extractedText, ...columns } = getColumns(knowledgeFile);
  const charCount = sql<number>`coalesce(2 * length(${extractedText}) - length(regexp_replace(${extractedText}, ${SUPPLEMENTARY_CHARACTERS}, '', 'g')), 0)`;

  return db
    .select({ ...columns, charCount: charCount.mapWith(Number) })
    .from(knowledgeFile)
    .where(inArray(knowledgeFile.knowledgeBaseId, knowledgeBaseIdsOfAgent(db, agentId)))
    .orderBy(asc(knowledgeFile.createdAt));
}

/** Confirms the file belongs to the agent. */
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

/** The `remove` outbox entry commits with the delete. */
export async function deleteKnowledgeFileById({
  id,
  agentId,
  toRemoveJob,
}: {
  id: string;
  agentId: string;
  toRemoveJob: (file: KnowledgeFileRemoval) => OutboxJob;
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

    await insertOutboxJobs(tx, deleted.map(toRemoveJob));
  });
}

type ReplacementFields = Partial<Pick<NewKnowledgeFile, 'storageKey' | 'mimeType' | 'fileSize'>>;

/** Refused on a locked agent. */
export async function resetKnowledgeFileForIngestion({
  id,
  agentId,
  toIngestJob,
  ...replacement
}: {
  id: string;
  agentId: string;
  toIngestJob: (file: KnowledgeFile) => OutboxJob;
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
      await insertOutboxJobs(tx, [toIngestJob(updated)]);
    }
    return updated ?? null;
  });
}

export interface KnowledgeFileForIngestion extends KnowledgeFile {
  organizationId: string;
}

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

/** A concurrent replace keeps 'pending' and gets a new `ingest` entry, since its job may have been deduplicated. Returns false then. */
export async function updateKnowledgeFileIngestState({
  id,
  storageKey,
  state,
  ingestJob,
}: {
  id: string;
  storageKey: string;
  state: KnowledgeFileIngestState;
  ingestJob: OutboxJob;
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
      await insertOutboxJobs(tx, [ingestJob]);
    }
    return false;
  });
}

/** Their job was lost. */
export async function listStuckKnowledgeFileRefs({
  before,
}: {
  before: Date;
}): Promise<KnowledgeBaseFileRef[]> {
  return db
    .select({ id: knowledgeFile.id, knowledgeBaseId: knowledgeFile.knowledgeBaseId })
    .from(knowledgeFile)
    .where(
      and(
        inArray(knowledgeFile.status, ['pending', 'ingesting']),
        lt(knowledgeFile.updatedAt, before),
      ),
    );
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

/** Clears the content hash, else the unchanged-bytes shortcut would skip the re-index. */
export async function queueKnowledgeFilesForReingestion({
  files,
  toIngestJob,
}: {
  files: KnowledgeBaseFileRef[];
  toIngestJob: (file: KnowledgeBaseFileRef) => OutboxJob;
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
    await insertOutboxJobs(tx, files.map(toIngestJob));
  });
}

export type KnowledgeFileForPrompt = { name: string; extractedText: string };

/** Also used for the agent's extracted-text budget. */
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

export interface KnowledgeFileToIndex {
  id: string;
  knowledgeBaseId: string;
  storageKey: string;
  extractedText: string;
}

/** Blank text yields no chunk. */
function readyFilesMissingFromIndexVersion(indexVersion: string) {
  return and(
    eq(knowledgeFile.status, 'ready'),
    sql`btrim(coalesce(${knowledgeFile.extractedText}, '')) <> ''`,
    notExists(
      db
        .select({ one: sql`1` })
        .from(knowledgeChunk)
        .where(
          and(
            eq(knowledgeChunk.fileId, knowledgeFile.id),
            eq(knowledgeChunk.indexVersion, indexVersion),
          ),
        ),
    ),
  );
}

export interface ListReadyFilesMissingFromIndexVersionInput {
  indexVersion: string;
  /** A file that fails once isn't fetched again. */
  afterFileId?: string;
  limit: number;
}

export async function listReadyKnowledgeFilesMissingFromIndexVersion({
  indexVersion,
  afterFileId,
  limit,
}: ListReadyFilesMissingFromIndexVersionInput): Promise<KnowledgeFileToIndex[]> {
  const rows = await db
    .select({
      id: knowledgeFile.id,
      knowledgeBaseId: knowledgeFile.knowledgeBaseId,
      storageKey: knowledgeFile.storageKey,
      extractedText: knowledgeFile.extractedText,
    })
    .from(knowledgeFile)
    .where(
      and(
        readyFilesMissingFromIndexVersion(indexVersion),
        afterFileId ? gt(knowledgeFile.id, afterFileId) : undefined,
      ),
    )
    .orderBy(asc(knowledgeFile.id))
    .limit(limit);

  return rows.flatMap((row) =>
    row.extractedText === null ? [] : [{ ...row, extractedText: row.extractedText }],
  );
}

export async function countReadyKnowledgeFilesMissingFromIndexVersion({
  indexVersion,
}: {
  indexVersion: string;
}): Promise<number> {
  const [row] = await db
    .select({ total: count() })
    .from(knowledgeFile)
    .where(readyFilesMissingFromIndexVersion(indexVersion));
  return row?.total ?? 0;
}

/** An index switch waits for them. */
export async function countInFlightKnowledgeFiles(): Promise<number> {
  const [row] = await db
    .select({ total: count() })
    .from(knowledgeFile)
    .where(inArray(knowledgeFile.status, ['pending', 'ingesting']));
  return row?.total ?? 0;
}
