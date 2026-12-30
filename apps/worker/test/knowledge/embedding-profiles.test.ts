import { createProfileEmbedder } from '@repo/knowledge/engine/ragna';
import type { EmbeddingProfile } from '@repo/knowledge/engine/ragna';
import { lastCreatedModel, resetProviderMocks } from '@repo/testing';
import { beforeEach, describe, expect, test } from 'bun:test';

const PROFILES: { profile: EmbeddingProfile; provider: string }[] = [
  {
    profile: { id: 'openai', model: 'text-embedding-3-small', dimensions: 1536 },
    provider: 'openai',
  },
  { profile: { id: 'mistral', model: 'mistral-embed', dimensions: 1024 }, provider: 'mistral' },
  {
    profile: { id: 'openai-compatible', model: 'bge-m3', dimensions: 1024 },
    provider: 'embedding',
  },
];

describe('createProfileEmbedder', () => {
  beforeEach(() => {
    resetProviderMocks();
  });

  test.each(PROFILES)('embeds with the $profile.id profile provider and model', async (entry) => {
    const embedder = createProfileEmbedder(entry.profile);

    await embedder.embedQuery('how long is lunch');

    const created = lastCreatedModel('embedding');
    expect(created?.provider).toBe(entry.provider);
    expect(created?.modelId).toBe(entry.profile.model);
  });
});
