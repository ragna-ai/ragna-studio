import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCachedEmbedder, embeddingCacheKey } from './embedding-cache';
import type { Embedder } from './embedding-cache';

function countingEmbedder(): Embedder & { textCalls: string[][]; queryCalls: string[] } {
  const textCalls: string[][] = [];
  const queryCalls: string[] = [];
  return {
    textCalls,
    queryCalls,
    embedTexts: async (texts) => {
      textCalls.push(texts);
      return texts.map((text) => [text.length, 1]);
    },
    embedQuery: async (text) => {
      queryCalls.push(text);
      return [text.length, 1];
    },
  };
}

describe('embeddingCacheKey', () => {
  it('is a stable sha256 that depends on model and text', () => {
    expect(embeddingCacheKey('m1', 'text')).toMatch(/^[0-9a-f]{64}$/);
    expect(embeddingCacheKey('m1', 'text')).toBe(embeddingCacheKey('m1', 'text'));
    expect(embeddingCacheKey('m1', 'text')).not.toBe(embeddingCacheKey('m2', 'text'));
    expect(embeddingCacheKey('m1', 'text')).not.toBe(embeddingCacheKey('m1', 'other'));
  });

  it('does not confuse a model and text that join to the same string', () => {
    expect(embeddingCacheKey('ab', 'c')).not.toBe(embeddingCacheKey('a', 'bc'));
  });
});

describe('createCachedEmbedder', () => {
  let directory: string;
  let cacheFile: string;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'embedding-cache-'));
    cacheFile = join(directory, 'embeddings.jsonl');
  });

  afterEach(async () => {
    await rm(directory, { recursive: true });
  });

  it('embeds only the texts it has not seen and keeps the order', async () => {
    const inner = countingEmbedder();
    const embedder = await createCachedEmbedder({ modelId: 'm', cacheFile, inner });

    await embedder.embedTexts(['aa', 'b']);
    const second = await embedder.embedTexts(['b', 'cccc', 'aa']);

    expect(inner.textCalls).toEqual([['aa', 'b'], ['cccc']]);
    expect(second).toEqual([
      [1, 1],
      [4, 1],
      [2, 1],
    ]);
  });

  it('shares vectors between documents and queries', async () => {
    const inner = countingEmbedder();
    const embedder = await createCachedEmbedder({ modelId: 'm', cacheFile, inner });

    await embedder.embedTexts(['same']);
    const query = await embedder.embedQuery('same');

    expect(inner.queryCalls).toEqual([]);
    expect(query).toEqual([4, 1]);
  });

  it('serves a second run from the file without calling the API', async () => {
    const firstInner = countingEmbedder();
    const first = await createCachedEmbedder({ modelId: 'm', cacheFile, inner: firstInner });
    await first.embedTexts(['aa']);
    await first.embedQuery('query');

    const secondInner = countingEmbedder();
    const second = await createCachedEmbedder({ modelId: 'm', cacheFile, inner: secondInner });
    expect(await second.embedTexts(['aa'])).toEqual([[2, 1]]);
    expect(await second.embedQuery('query')).toEqual([5, 1]);
    expect(secondInner.textCalls).toEqual([]);
    expect(secondInner.queryCalls).toEqual([]);
  });

  it('does not reuse vectors of another model', async () => {
    const first = await createCachedEmbedder({
      modelId: 'm1',
      cacheFile,
      inner: countingEmbedder(),
    });
    await first.embedTexts(['aa']);

    const inner = countingEmbedder();
    const other = await createCachedEmbedder({ modelId: 'm2', cacheFile, inner });
    await other.embedTexts(['aa']);
    expect(inner.textCalls).toEqual([['aa']]);
  });

  it('bypasses reading and writing when the cache is off', async () => {
    const inner = countingEmbedder();
    const embedder = await createCachedEmbedder({ modelId: 'm', cacheFile, inner, enabled: false });

    await embedder.embedTexts(['aa']);
    await embedder.embedTexts(['aa']);

    expect(inner.textCalls).toEqual([['aa'], ['aa']]);
    expect(await readFile(cacheFile, 'utf8').catch(() => null)).toBeNull();
  });

  it('ignores a cache line that is cut off', async () => {
    const first = await createCachedEmbedder({
      modelId: 'm',
      cacheFile,
      inner: countingEmbedder(),
    });
    await first.embedTexts(['aa']);
    const content = await readFile(cacheFile, 'utf8');
    await Bun.write(cacheFile, `${content}{"key":"broken`);

    const inner = countingEmbedder();
    const second = await createCachedEmbedder({ modelId: 'm', cacheFile, inner });
    expect(await second.embedTexts(['aa'])).toEqual([[2, 1]]);
    expect(inner.textCalls).toEqual([]);
  });
});
