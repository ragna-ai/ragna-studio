import type {
  IndexedFile,
  IngestInput,
  IngestProgress,
  KnowledgeEngine,
  KnowledgePassage,
  ReadPassagesInput,
  RetrieveInput,
} from '../engine/knowledge-engine.types';
import { chunkMarkdown } from '../engine/ragna/chunker';

const MAX_PASSAGES_EACH_SIDE = 3;

interface StoredPassage extends KnowledgePassage {
  knowledgeBaseId: string;
}

function wordsOf(text: string): string[] {
  return text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

/** Ranks by how many query words a passage contains, then by reading order. For core and API tests. */
export function createInMemoryKnowledgeEngine(): KnowledgeEngine {
  const passagesByFile = new Map<string, StoredPassage[]>();

  async function startIngest(input: IngestInput): Promise<IngestProgress> {
    const chunks = chunkMarkdown(await input.readText());
    passagesByFile.set(
      input.fileId,
      chunks.map((chunk, position) => ({
        fileId: input.fileId,
        knowledgeBaseId: input.knowledgeBaseId,
        position,
        content: chunk.content,
        headingPath: chunk.headingPath,
      })),
    );
    return { state: 'done', engineRef: input.fileId };
  }

  async function getIngestProgress(ref: string): Promise<IngestProgress> {
    return { state: 'done', engineRef: ref };
  }

  async function removeFile(ref: string): Promise<void> {
    passagesByFile.delete(ref);
  }

  async function listIndexedFiles(knowledgeBaseId: string): Promise<IndexedFile[]> {
    return [...passagesByFile.entries()]
      .filter(([, passages]) => passages[0]?.knowledgeBaseId === knowledgeBaseId)
      .map(([fileId]) => ({ fileId, engineRef: fileId }));
  }

  async function retrieve(input: RetrieveInput): Promise<KnowledgePassage[]> {
    const queryWords = new Set(wordsOf(input.query));
    return [...passagesByFile.values()]
      .flat()
      .filter((passage) => input.knowledgeBaseIds.includes(passage.knowledgeBaseId))
      .filter((passage) => !input.fileIds || input.fileIds.includes(passage.fileId))
      .map((passage) => ({
        passage,
        matches: new Set(wordsOf(passage.content).filter((word) => queryWords.has(word))).size,
      }))
      .filter(({ matches }) => matches > 0)
      .sort((a, b) => b.matches - a.matches)
      .slice(0, input.limit)
      .map(({ passage }) => toPassage(passage));
  }

  async function readPassages(input: ReadPassagesInput): Promise<KnowledgePassage[]> {
    const before = Math.min(input.before, MAX_PASSAGES_EACH_SIDE);
    const after = Math.min(input.after, MAX_PASSAGES_EACH_SIDE);
    return (passagesByFile.get(input.fileId) ?? [])
      .filter((passage) => input.knowledgeBaseIds.includes(passage.knowledgeBaseId))
      .filter(
        (passage) =>
          passage.position >= input.position - before && passage.position <= input.position + after,
      )
      .map(toPassage);
  }

  return { startIngest, getIngestProgress, removeFile, listIndexedFiles, retrieve, readPassages };
}

function toPassage(passage: StoredPassage): KnowledgePassage {
  return {
    fileId: passage.fileId,
    position: passage.position,
    content: passage.content,
    headingPath: passage.headingPath,
  };
}
