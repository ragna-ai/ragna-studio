import { replaceKnowledgeFileChunksInIndexVersion } from '@repo/database';
import { chunkMarkdown } from './chunker';
import type { Embedder } from './embedder';
import type { EmbeddingProfile } from './embedding-profiles';

const HEADING_SEPARATOR = ' > ';

export interface IndexFileTextInput {
  fileId: string;
  knowledgeBaseId: string;
  indexVersion: string;
  text: string;
  /** Writes only while the file is still `ready` with this storage key. */
  onlyIfReadyWithStorageKey?: string;
  /** Stops the embedding calls and the write. */
  signal?: AbortSignal;
}

export interface FileIndexer {
  /**
   * Chunks the text, embeds it and replaces the file's chunks in one index version.
   * Returns false when the storage key guard skipped the write.
   */
  indexFileText(input: IndexFileTextInput): Promise<boolean>;
  /** Throws when an embedding doesn't match the profile's dimensions. */
  assertDimensions(embeddings: number[][]): void;
}

/** The chunk, embed and write step shared by normal ingestion and the index switch. */
export function createFileIndexer(
  profile: EmbeddingProfile,
  getEmbedder: () => Embedder,
): FileIndexer {
  function assertDimensions(embeddings: number[][]): void {
    const wrong = embeddings.find((embedding) => embedding.length !== profile.dimensions);
    if (wrong) {
      throw new Error(
        `Embedding has ${wrong.length} dimensions, the ${profile.id} profile expects ${profile.dimensions}`,
      );
    }
  }

  async function indexFileText({
    fileId,
    knowledgeBaseId,
    indexVersion,
    text,
    onlyIfReadyWithStorageKey,
    signal,
  }: IndexFileTextInput): Promise<boolean> {
    const chunks = chunkMarkdown(text);
    const embeddings = await getEmbedder().embedTexts(
      chunks.map(
        (chunk) =>
          `${profile.documentPrefix ?? ''}${embeddedTextOf(chunk.headingPath, chunk.content)}`,
      ),
      signal,
    );
    signal?.throwIfAborted();
    assertDimensions(embeddings);
    return replaceKnowledgeFileChunksInIndexVersion({
      fileId,
      knowledgeBaseId,
      indexVersion,
      onlyIfReadyWithStorageKey,
      chunks: chunks.map((chunk, chunkIndex) => ({
        chunkIndex,
        headingPath: chunk.headingPath,
        content: chunk.content,
        embedding: embeddings[chunkIndex] ?? [],
      })),
    });
  }

  return { indexFileText, assertDimensions };
}

/** What gets embedded: the heading path gives a passage the context its plain text lacks. */
function embeddedTextOf(headingPath: string[], content: string): string {
  if (headingPath.length === 0) return content;
  return `${headingPath.join(HEADING_SEPARATOR)}\n${content}`;
}
