import { and, asc, cosineDistance, eq, inArray, sql } from 'drizzle-orm';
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
}: {
  agentId: string;
}): Promise<KnowledgeFileMeta[]> {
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
      ),
    )
    .orderBy(asc(knowledgeFile.createdAt));

  return rows;
}
