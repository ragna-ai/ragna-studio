import { createHash } from 'node:crypto';
import { appendFile, mkdir, readFile } from 'node:fs/promises';
import { dirname } from 'node:path';

export interface Embedder {
  embedTexts(texts: string[]): Promise<number[][]>;
  embedQuery(text: string): Promise<number[]>;
}

export interface CachedEmbedderOptions {
  modelId: string;
  /** JSONL file, one `{ key, embedding }` per line. */
  cacheFile: string;
  inner: Embedder;
  /** false calls the inner embedder every time and never touches the file. */
  enabled?: boolean;
}

interface CacheLine {
  key: string;
  embedding: number[];
}

/** Hash of model id and text. The NUL separator keeps ("ab", "c") apart from ("a", "bc"). */
export function embeddingCacheKey(modelId: string, text: string): string {
  return createHash('sha256').update(`${modelId}\0${text}`).digest('hex');
}

function isCacheLine(value: unknown): value is CacheLine {
  return (
    typeof value === 'object' &&
    value !== null &&
    'key' in value &&
    typeof value.key === 'string' &&
    'embedding' in value &&
    Array.isArray(value.embedding)
  );
}

async function readCacheFile(cacheFile: string): Promise<Map<string, number[]>> {
  const embeddings = new Map<string, number[]>();
  const content = await readFile(cacheFile, 'utf8').catch(() => '');
  for (const line of content.split('\n')) {
    if (!line) continue;
    try {
      const parsed: unknown = JSON.parse(line);
      if (isCacheLine(parsed)) embeddings.set(parsed.key, parsed.embedding);
    } catch {
      // a line cut off by an interrupted run is simply embedded again
    }
  }
  return embeddings;
}

/** Wraps an embedder with a disk cache, so unchanged corpus and questions need no API calls. */
export async function createCachedEmbedder(options: CachedEmbedderOptions): Promise<Embedder> {
  const { modelId, cacheFile, inner, enabled = true } = options;
  if (!enabled) return inner;

  const embeddings = await readCacheFile(cacheFile);
  await mkdir(dirname(cacheFile), { recursive: true });

  function keyOf(text: string): string {
    return embeddingCacheKey(modelId, text);
  }

  async function remember(entries: { text: string; embedding: number[] }[]): Promise<void> {
    const lines = entries.map(({ text, embedding }) => {
      embeddings.set(keyOf(text), embedding);
      return JSON.stringify({ key: keyOf(text), embedding });
    });
    await appendFile(cacheFile, `${lines.join('\n')}\n`);
  }

  async function embedTexts(texts: string[]): Promise<number[][]> {
    const missingTexts = [...new Set(texts.filter((text) => !embeddings.has(keyOf(text))))];
    if (missingTexts.length > 0) {
      const created = await inner.embedTexts(missingTexts);
      if (created.length !== missingTexts.length) {
        throw new Error('The embedder returned a different number of vectors than texts');
      }
      await remember(
        missingTexts.map((text, index) => ({ text, embedding: created[index] ?? [] })),
      );
    }
    return texts.map((text) => embeddings.get(keyOf(text)) ?? []);
  }

  async function embedQuery(text: string): Promise<number[]> {
    const cached = embeddings.get(keyOf(text));
    if (cached) return cached;
    const embedding = await inner.embedQuery(text);
    await remember([{ text, embedding }]);
    return embedding;
  }

  return { embedTexts, embedQuery };
}
