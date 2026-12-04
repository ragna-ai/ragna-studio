import {
  deleteKnowledgeChunksByFileId,
  getActiveKnowledgeIndexVersion,
  hybridSearchKnowledgeChunks,
  listFileIdsInKnowledgeIndexVersion,
  listKnowledgeChunksInRange,
  replaceKnowledgeFileChunksInIndexVersion,
  type KnowledgePassageRow,
} from '@repo/database';
import type {
  IndexedFile,
  IngestInput,
  IngestProgress,
  KnowledgeEngine,
  KnowledgePassage,
  ReadPassagesInput,
  RetrieveInput,
} from '../knowledge-engine.types';
import { chunkMarkdown } from './chunker';
import type { Embedder } from './embedder';
import {
  createProfileEmbedder,
  getConfiguredEmbeddingProfile,
  type EmbeddingProfile,
} from './embedding-profiles';
import { ensureIndexVersion } from './index-version';

const MAX_PASSAGES_EACH_SIDE = 3;
const HEADING_SEPARATOR = ' > ';

export interface RagnaKnowledgeEngineOptions {
  /** Defaults to the configured profile. */
  profile?: EmbeddingProfile;
  /** Defaults to the profile's provider. Tests and the eval inject their own. */
  embedder?: Embedder;
}

/** Chunks Markdown, embeds it and keeps it in Postgres. Search is vector plus full text. */
export function createRagnaKnowledgeEngine(
  options: RagnaKnowledgeEngineOptions = {},
): KnowledgeEngine {
  const profile = options.profile ?? getConfiguredEmbeddingProfile();
  let embedder = options.embedder;
  const getEmbedder = (): Embedder => (embedder ??= createProfileEmbedder(profile));

  async function embedPassages(texts: string[]): Promise<number[][]> {
    const embeddings = await getEmbedder().embedTexts(
      texts.map((text) => `${profile.documentPrefix ?? ''}${text}`),
    );
    assertDimensions(embeddings);
    return embeddings;
  }

  function assertDimensions(embeddings: number[][]): void {
    const wrong = embeddings.find((embedding) => embedding.length !== profile.dimensions);
    if (wrong) {
      throw new Error(
        `Embedding has ${wrong.length} dimensions, the ${profile.id} profile expects ${profile.dimensions}`,
      );
    }
  }

  async function ingest(input: IngestInput): Promise<void> {
    const chunks = chunkMarkdown(await input.readText());
    const embeddings = await embedPassages(
      chunks.map((chunk) => embeddedTextOf(chunk.headingPath, chunk.content)),
    );
    const indexVersion = await ensureIndexVersion(profile);
    await replaceKnowledgeFileChunksInIndexVersion({
      fileId: input.fileId,
      knowledgeBaseId: input.knowledgeBaseId,
      indexVersion,
      chunks: chunks.map((chunk, chunkIndex) => ({
        chunkIndex,
        headingPath: chunk.headingPath,
        content: chunk.content,
        embedding: embeddings[chunkIndex] ?? [],
      })),
    });
  }

  async function startIngest(input: IngestInput): Promise<IngestProgress> {
    try {
      await ingest(input);
    } catch (error) {
      return { state: 'failed', reason: error instanceof Error ? error.message : String(error) };
    }
    return { state: 'done', engineRef: input.fileId };
  }

  async function getIngestProgress(ref: string): Promise<IngestProgress> {
    return { state: 'done', engineRef: ref };
  }

  async function removeFile(ref: string): Promise<void> {
    await deleteKnowledgeChunksByFileId({ fileId: ref });
  }

  async function listIndexedFiles(knowledgeBaseId: string): Promise<IndexedFile[]> {
    const active = await getActiveKnowledgeIndexVersion();
    if (!active) return [];
    const fileIds = await listFileIdsInKnowledgeIndexVersion({
      indexVersion: active.id,
      knowledgeBaseId,
    });
    return fileIds.map((fileId) => ({ fileId, engineRef: fileId }));
  }

  async function retrieve(input: RetrieveInput): Promise<KnowledgePassage[]> {
    const active = await getActiveKnowledgeIndexVersion();
    if (!active) return [];
    const queryEmbedding = await getEmbedder().embedQuery(
      `${profile.queryPrefix ?? ''}${input.query}`,
    );
    assertDimensions([queryEmbedding]);
    const rows = await hybridSearchKnowledgeChunks({
      knowledgeBaseIds: input.knowledgeBaseIds,
      fileIds: input.fileIds,
      indexVersion: active.id,
      queryText: input.query,
      queryEmbedding,
      limit: input.limit,
    });
    return rows.map(toPassage);
  }

  async function readPassages(input: ReadPassagesInput): Promise<KnowledgePassage[]> {
    const active = await getActiveKnowledgeIndexVersion();
    if (!active) return [];
    const before = Math.min(input.before, MAX_PASSAGES_EACH_SIDE);
    const after = Math.min(input.after, MAX_PASSAGES_EACH_SIDE);
    const rows = await listKnowledgeChunksInRange({
      knowledgeBaseIds: input.knowledgeBaseIds,
      fileId: input.fileId,
      indexVersion: active.id,
      fromChunkIndex: input.position - before,
      toChunkIndex: input.position + after,
    });
    return rows.map(toPassage);
  }

  return { startIngest, getIngestProgress, removeFile, listIndexedFiles, retrieve, readPassages };
}

/** What gets embedded: the heading path gives a passage the context its plain text lacks. */
function embeddedTextOf(headingPath: string[], content: string): string {
  if (headingPath.length === 0) return content;
  return `${headingPath.join(HEADING_SEPARATOR)}\n${content}`;
}

function toPassage(row: KnowledgePassageRow): KnowledgePassage {
  return {
    fileId: row.fileId,
    position: row.chunkIndex,
    content: row.content,
    headingPath: row.headingPath,
  };
}
