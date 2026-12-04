import type { Embedder, EmbeddingProfile } from '@repo/knowledge/engine/ragna';

export const FAKE_EMBEDDING_DIMENSIONS = 32;

export const FAKE_EMBEDDING_PROFILE: EmbeddingProfile = {
  id: 'openai-compatible',
  model: 'fake-embedder',
  dimensions: FAKE_EMBEDDING_DIMENSIONS,
};

function bucketOf(word: string): number {
  let hash = 0;
  for (const character of word) hash = (hash * 31 + character.charCodeAt(0)) % 1_000_003;
  return hash % FAKE_EMBEDDING_DIMENSIONS;
}

/** Bag of words hashed into a fixed number of buckets: the same text always gives the same unit vector. */
export function embedDeterministically(text: string): number[] {
  const vector = Array.from({ length: FAKE_EMBEDDING_DIMENSIONS }, () => 0);
  for (const word of text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []) {
    vector[bucketOf(word)] = (vector[bucketOf(word)] ?? 0) + 1;
  }
  const length = Math.sqrt(vector.reduce((total, value) => total + value * value, 0)) || 1;
  return vector.map((value) => value / length);
}

export const fakeEmbedder: Embedder = {
  async embedTexts(texts) {
    return texts.map(embedDeterministically);
  },
  async embedQuery(text) {
    return embedDeterministically(text);
  },
};
