import { EMBEDDING_MODEL_ID } from '@repo/ai';
import type {
  EngineFileRef,
  IndexedFile,
  IngestInput,
  IngestProgress,
  KnowledgeEngine,
  KnowledgePassage,
  ReadPassagesInput,
  RetrieveInput,
} from '@repo/knowledge';
import type { Embedder } from './embedding-cache';
import { chunkText } from '../../../src/processors/agent-context-chunker';

export const LEGACY_ENGINE_ID = 'legacy';
export const LEGACY_EMBEDDING_MODEL_ID = EMBEDDING_MODEL_ID;

interface StoredPassage extends KnowledgePassage {
  knowledgeBaseId: string;
  embedding: number[];
}

function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let index = 0; index < a.length; index++) {
    const x = a[index] ?? 0;
    const y = b[index] ?? 0;
    dot += x * y;
    normA += x * x;
    normB += y * y;
  }
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

/**
 * Today's pipeline behind the engine port, in memory: same chunker, same embeddings, cosine ranking.
 * Deleted together with the old code.
 */
export function createLegacyEngine(embedder: Embedder): KnowledgeEngine {
  const passagesByFile = new Map<EngineFileRef, StoredPassage[]>();

  async function startIngest(input: IngestInput): Promise<IngestProgress> {
    const text = (await input.readFile()).toString('utf8');
    const chunks = chunkText(text);
    const embeddings = await embedder.embedTexts(chunks);
    passagesByFile.set(
      input.fileId,
      chunks.map((content, position) => ({
        fileId: input.fileId,
        knowledgeBaseId: input.knowledgeBaseId,
        position,
        content,
        headingPath: [],
        embedding: embeddings[position] ?? [],
      })),
    );
    return { state: 'done', engineRef: input.fileId };
  }

  async function getIngestProgress(ref: EngineFileRef): Promise<IngestProgress> {
    return passagesByFile.has(ref)
      ? { state: 'done', engineRef: ref }
      : { state: 'failed', reason: 'unknown file' };
  }

  async function removeFile(ref: EngineFileRef): Promise<void> {
    passagesByFile.delete(ref);
  }

  async function listIndexedFiles(knowledgeBaseId: string): Promise<IndexedFile[]> {
    return [...passagesByFile.entries()]
      .filter(([, passages]) => passages[0]?.knowledgeBaseId === knowledgeBaseId)
      .map(([fileId]) => ({ fileId, engineRef: fileId }));
  }

  async function retrieve(input: RetrieveInput): Promise<KnowledgePassage[]> {
    const queryEmbedding = await embedder.embedQuery(input.query);
    return [...passagesByFile.values()]
      .flat()
      .filter((passage) => input.knowledgeBaseIds.includes(passage.knowledgeBaseId))
      .filter((passage) => !input.fileIds || input.fileIds.includes(passage.fileId))
      .map((passage) => ({
        passage,
        similarity: cosineSimilarity(queryEmbedding, passage.embedding),
      }))
      .sort((a, b) => b.similarity - a.similarity)
      .slice(0, input.limit)
      .map(({ passage }) => toKnowledgePassage(passage));
  }

  async function readPassages(input: ReadPassagesInput): Promise<KnowledgePassage[]> {
    const passages = passagesByFile.get(input.fileId) ?? [];
    return passages
      .filter(
        (passage) =>
          passage.position >= input.position - input.before &&
          passage.position <= input.position + input.after,
      )
      .map(toKnowledgePassage);
  }

  return { startIngest, getIngestProgress, removeFile, listIndexedFiles, retrieve, readPassages };
}

function toKnowledgePassage(passage: StoredPassage): KnowledgePassage {
  return {
    fileId: passage.fileId,
    position: passage.position,
    content: passage.content,
    headingPath: passage.headingPath,
  };
}
