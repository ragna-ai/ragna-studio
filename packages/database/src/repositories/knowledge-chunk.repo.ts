import { and, asc, between, cosineDistance, eq, inArray, sql } from 'drizzle-orm';
import { db } from '../db';
import type { NewKnowledgeChunk } from '../schema';
import { knowledgeChunk, knowledgeFile } from '../schema';
import { getActiveKnowledgeIndexVersion, knowledgeBaseIdsOfAgent } from './knowledge-base.repo';

export type { KnowledgeChunk, NewKnowledgeChunk } from '../schema';

/** The index version the current chunker and embedder write. Search reads it once it is active. */
export const LEGACY_INDEX_VERSION = 'legacy';

export interface ReplaceKnowledgeFileChunksInput {
  fileId: string;
  knowledgeBaseId: string;
  extractedText: string;
  isTruncated: boolean;
  chunks: { chunkIndex: number; content: string; embedding: number[] }[];
}

// Runs as a single transaction so a `ready` file always has its chunks
// in place: the file row and its chunks flip together, never one
// without the other.
export async function replaceKnowledgeFileChunksAndMarkReady({
  fileId,
  knowledgeBaseId,
  extractedText,
  isTruncated,
  chunks,
}: ReplaceKnowledgeFileChunksInput): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.delete(knowledgeChunk).where(eq(knowledgeChunk.fileId, fileId));

    if (chunks.length > 0) {
      const records: NewKnowledgeChunk[] = chunks.map((chunk) => ({
        fileId,
        knowledgeBaseId,
        indexVersion: LEGACY_INDEX_VERSION,
        chunkIndex: chunk.chunkIndex,
        content: chunk.content,
        embedding: chunk.embedding,
      }));

      await tx.insert(knowledgeChunk).values(records);
    }

    await tx
      .update(knowledgeFile)
      .set({
        status: 'ready',
        extractedText,
        isTruncated,
        errorMessage: null,
      })
      .where(eq(knowledgeFile.id, fileId));
  });
}

export async function deleteKnowledgeChunksByFileId({ fileId }: { fileId: string }): Promise<void> {
  await db.delete(knowledgeChunk).where(eq(knowledgeChunk.fileId, fileId));
}

export interface KnowledgeChunkSearchResult {
  fileName: string;
  content: string;
  distance: number;
}

// Exact cosine scan over the chunks of one agent's knowledge base in the active index version,
// joined to `ready` files so a file mid-replace drops out of search even if its old chunks still
// exist for a moment.
export async function searchKnowledgeChunks({
  agentId,
  queryEmbedding,
  limit,
}: {
  agentId: string;
  queryEmbedding: number[];
  limit: number;
}): Promise<KnowledgeChunkSearchResult[]> {
  const activeVersion = await getActiveKnowledgeIndexVersion();
  if (!activeVersion) {
    return [];
  }

  const distance = sql<number>`${cosineDistance(knowledgeChunk.embedding, queryEmbedding)}`;

  const rows = await db
    .select({
      fileName: knowledgeFile.name,
      content: knowledgeChunk.content,
      distance,
    })
    .from(knowledgeChunk)
    .innerJoin(knowledgeFile, eq(knowledgeChunk.fileId, knowledgeFile.id))
    .where(
      and(
        inArray(knowledgeChunk.knowledgeBaseId, knowledgeBaseIdsOfAgent(db, agentId)),
        eq(knowledgeChunk.indexVersion, activeVersion.id),
        eq(knowledgeFile.status, 'ready'),
      ),
    )
    .orderBy(asc(distance))
    .limit(limit);

  return rows;
}

export interface KnowledgeFileMeta {
  id: string;
  name: string;
  charCount: number;
}

// Returns sizes only, never `extractedText` itself (up to 5MB per file),
// so prompt building can decide injection vs. retrieval mode without loading
// the text it might not even use.
export async function getReadyKnowledgeFileMeta({
  agentId,
  fileIds,
}: {
  agentId: string;
  /** Only these files, when the run is pinned to approved ones. */
  fileIds?: string[];
}): Promise<KnowledgeFileMeta[]> {
  if (fileIds?.length === 0) return [];

  const rows = await db
    .select({
      id: knowledgeFile.id,
      name: knowledgeFile.name,
      charCount: sql<number>`length(${knowledgeFile.extractedText})`,
    })
    .from(knowledgeFile)
    .where(
      and(
        inArray(knowledgeFile.knowledgeBaseId, knowledgeBaseIdsOfAgent(db, agentId)),
        eq(knowledgeFile.status, 'ready'),
        fileIds ? inArray(knowledgeFile.id, fileIds) : undefined,
      ),
    )
    .orderBy(asc(knowledgeFile.createdAt));

  return rows;
}

export interface PinnedKnowledgeFilesInput {
  agentId: string;
  fileIds: string[];
}

/** The ready files of the agent's knowledge base among these ids, oldest first, with their text. */
export async function getReadyPinnedKnowledgeFilesForPrompt({
  agentId,
  fileIds,
}: PinnedKnowledgeFilesInput): Promise<{ name: string; extractedText: string }[]> {
  if (fileIds.length === 0) return [];

  const rows = await db
    .select({ name: knowledgeFile.name, extractedText: knowledgeFile.extractedText })
    .from(knowledgeFile)
    .where(
      and(
        inArray(knowledgeFile.knowledgeBaseId, knowledgeBaseIdsOfAgent(db, agentId)),
        eq(knowledgeFile.status, 'ready'),
        inArray(knowledgeFile.id, fileIds),
      ),
    )
    .orderBy(asc(knowledgeFile.createdAt));

  return rows
    .filter((row): row is { name: string; extractedText: string } => row.extractedText !== null)
    .map((row) => ({ name: row.name, extractedText: row.extractedText }));
}

/** Ids of the knowledge bases the agent owns. */
export async function listKnowledgeBaseIdsOfAgent(agentId: string): Promise<string[]> {
  const rows = await knowledgeBaseIdsOfAgent(db, agentId);
  return rows.map((row) => row.id);
}

export interface AuthorizeKnowledgeFilesInput {
  workspaceId: string;
  knowledgeBaseIds: string[];
  /** When set, only these files are allowed. */
  pinnedFileIds?: string[];
  /** The files an engine returned passages for. */
  candidateFileIds: string[];
}

export interface AuthorizedKnowledgeFile {
  id: string;
  name: string;
}

/**
 * The candidate files a search may show: ready, in the workspace, in one of the knowledge bases and
 * among the pinned files when there are any. The security boundary of retrieval: engine filters only narrow.
 */
export async function listAuthorizedKnowledgeFiles({
  workspaceId,
  knowledgeBaseIds,
  pinnedFileIds,
  candidateFileIds,
}: AuthorizeKnowledgeFilesInput): Promise<AuthorizedKnowledgeFile[]> {
  if (candidateFileIds.length === 0 || knowledgeBaseIds.length === 0) return [];
  if (pinnedFileIds?.length === 0) return [];

  return db
    .select({ id: knowledgeFile.id, name: knowledgeFile.name })
    .from(knowledgeFile)
    .where(
      and(
        inArray(knowledgeFile.id, candidateFileIds),
        eq(knowledgeFile.workspaceId, workspaceId),
        inArray(knowledgeFile.knowledgeBaseId, knowledgeBaseIds),
        eq(knowledgeFile.status, 'ready'),
        pinnedFileIds ? inArray(knowledgeFile.id, pinnedFileIds) : undefined,
      ),
    );
}

export interface EngineChunkInput {
  chunkIndex: number;
  headingPath: string[];
  content: string;
  embedding: number[];
}

export interface ReplaceFileChunksInIndexVersionInput {
  fileId: string;
  knowledgeBaseId: string;
  indexVersion: string;
  chunks: EngineChunkInput[];
}

/** Replaces the file's chunks in one index version. Chunks of other versions stay. */
export async function replaceKnowledgeFileChunksInIndexVersion({
  fileId,
  knowledgeBaseId,
  indexVersion,
  chunks,
}: ReplaceFileChunksInIndexVersionInput): Promise<void> {
  await db.transaction(async (tx) => {
    await tx
      .delete(knowledgeChunk)
      .where(and(eq(knowledgeChunk.fileId, fileId), eq(knowledgeChunk.indexVersion, indexVersion)));
    if (chunks.length === 0) return;

    const records: NewKnowledgeChunk[] = chunks.map((chunk) => ({
      fileId,
      knowledgeBaseId,
      indexVersion,
      chunkIndex: chunk.chunkIndex,
      headingPath: chunk.headingPath,
      content: chunk.content,
      embedding: chunk.embedding,
    }));
    await tx.insert(knowledgeChunk).values(records);
  });
}

export interface KnowledgePassageRow {
  fileId: string;
  chunkIndex: number;
  headingPath: string[];
  content: string;
}

export interface HybridSearchInput {
  knowledgeBaseIds: string[];
  fileIds?: string[];
  indexVersion: string;
  queryText: string;
  queryEmbedding: number[];
  limit: number;
}

const VECTOR_CANDIDATES = 50;
const FULL_TEXT_CANDIDATES = 50;
const RECIPROCAL_RANK_FUSION_K = 60;

interface HybridSearchRow {
  file_id: string;
  chunk_index: number;
  heading_path: string[];
  content: string;
}

/**
 * One statement: the nearest chunks by cosine distance and the best by full-text rank, fused by
 * reciprocal rank. Exact scan. Callers authorise the scope, this only narrows.
 */
export async function hybridSearchKnowledgeChunks({
  knowledgeBaseIds,
  fileIds,
  indexVersion,
  queryText,
  queryEmbedding,
  limit,
}: HybridSearchInput): Promise<KnowledgePassageRow[]> {
  if (knowledgeBaseIds.length === 0 || fileIds?.length === 0) return [];

  const idList = (ids: string[]) =>
    sql.join(
      ids.map((id) => sql`${id}`),
      sql`, `,
    );
  const fileFilter = fileIds ? sql`AND file_id IN (${idList(fileIds)})` : sql``;
  const vector = JSON.stringify(queryEmbedding);

  const result = await db.execute<HybridSearchRow>(sql`
    WITH scoped AS (
      SELECT id, file_id, chunk_index, heading_path, content, embedding, search
      FROM knowledge_chunks
      WHERE knowledge_base_id IN (${idList(knowledgeBaseIds)})
        AND index_version = ${indexVersion}
        ${fileFilter}
    ),
    vector_ranked AS (
      SELECT id, ROW_NUMBER() OVER (ORDER BY embedding <=> ${vector}::vector) AS rank
      FROM scoped
      ORDER BY embedding <=> ${vector}::vector
      LIMIT ${VECTOR_CANDIDATES}
    ),
    text_ranked AS (
      SELECT scoped.id, ROW_NUMBER() OVER (ORDER BY ts_rank(scoped.search, query.value) DESC) AS rank
      FROM scoped, plainto_tsquery('simple', ${queryText}) AS query(value)
      WHERE scoped.search @@ query.value
      ORDER BY ts_rank(scoped.search, query.value) DESC
      LIMIT ${FULL_TEXT_CANDIDATES}
    ),
    fused AS (
      SELECT id, SUM(1.0 / (${RECIPROCAL_RANK_FUSION_K} + rank)) AS score
      FROM (SELECT id, rank FROM vector_ranked UNION ALL SELECT id, rank FROM text_ranked) AS ranked
      GROUP BY id
    )
    SELECT scoped.file_id, scoped.chunk_index, scoped.heading_path, scoped.content
    FROM fused
    JOIN scoped ON scoped.id = fused.id
    ORDER BY fused.score DESC, scoped.file_id, scoped.chunk_index
    LIMIT ${limit}
  `);

  return result.rows.map((row) => ({
    fileId: row.file_id,
    chunkIndex: row.chunk_index,
    headingPath: row.heading_path,
    content: row.content,
  }));
}

export interface ListFileChunksInRangeInput {
  knowledgeBaseIds: string[];
  fileId: string;
  indexVersion: string;
  fromChunkIndex: number;
  toChunkIndex: number;
}

/** Chunks of one file between two positions, in reading order. */
export async function listKnowledgeChunksInRange({
  knowledgeBaseIds,
  fileId,
  indexVersion,
  fromChunkIndex,
  toChunkIndex,
}: ListFileChunksInRangeInput): Promise<KnowledgePassageRow[]> {
  if (knowledgeBaseIds.length === 0) return [];

  return db
    .select({
      fileId: knowledgeChunk.fileId,
      chunkIndex: knowledgeChunk.chunkIndex,
      headingPath: knowledgeChunk.headingPath,
      content: knowledgeChunk.content,
    })
    .from(knowledgeChunk)
    .where(
      and(
        inArray(knowledgeChunk.knowledgeBaseId, knowledgeBaseIds),
        eq(knowledgeChunk.fileId, fileId),
        eq(knowledgeChunk.indexVersion, indexVersion),
        between(knowledgeChunk.chunkIndex, fromChunkIndex, toChunkIndex),
      ),
    )
    .orderBy(asc(knowledgeChunk.chunkIndex));
}

/** Ids of the files that have chunks in an index version, optionally of one knowledge base. */
export async function listFileIdsInKnowledgeIndexVersion({
  indexVersion,
  knowledgeBaseId,
}: {
  indexVersion: string;
  knowledgeBaseId?: string;
}): Promise<string[]> {
  const rows = await db
    .selectDistinct({ fileId: knowledgeChunk.fileId })
    .from(knowledgeChunk)
    .where(
      and(
        eq(knowledgeChunk.indexVersion, indexVersion),
        knowledgeBaseId ? eq(knowledgeChunk.knowledgeBaseId, knowledgeBaseId) : undefined,
      ),
    );
  return rows.map((row) => row.fileId);
}
