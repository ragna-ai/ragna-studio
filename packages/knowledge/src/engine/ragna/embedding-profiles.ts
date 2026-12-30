import { getEmbeddingModel } from '@repo/ai-core';
import { config, EMBEDDING_PROFILE_IDS } from '@repo/config';
import { embed, embedMany } from 'ai';
import * as z from 'zod';
import { embedInBatches, type Embedder } from './embedder';

export const embeddingProfileIdSchema = z.enum(EMBEDDING_PROFILE_IDS);
export type EmbeddingProfileId = z.infer<typeof embeddingProfileIdSchema>;

export interface EmbeddingProfile {
  id: EmbeddingProfileId;
  model: string;
  dimensions: number;
  /** For models trained with a query instruction. */
  queryPrefix?: string;
  documentPrefix?: string;
}

const OPENAI_DEFAULTS = { model: 'text-embedding-3-small', dimensions: 1536 };
const MISTRAL_DEFAULTS = { model: 'mistral-embed', dimensions: 1024 };

/** Config validation guarantees the openai-compatible keys. */
export function getConfiguredEmbeddingProfile(): EmbeddingProfile {
  const id = embeddingProfileIdSchema.parse(config.embeddingProfile);
  const defaults = id === 'mistral' ? MISTRAL_DEFAULTS : OPENAI_DEFAULTS;
  return {
    id,
    model: config.embeddingModel || defaults.model,
    dimensions: config.embeddingDimensions ?? defaults.dimensions,
  };
}

/** Adds no prefixes, that is the engine's job. */
export function createProfileEmbedder(profile: EmbeddingProfile): Embedder {
  const model = getEmbeddingModel({ provider: profile.id, model: profile.model });
  return {
    async embedTexts(texts, signal) {
      return embedInBatches(
        texts,
        async (batch) => {
          const result = await embedMany({ model, values: batch, abortSignal: signal });
          return result.embeddings;
        },
        signal,
      );
    },
    async embedQuery(text) {
      const result = await embed({ model, value: text });
      return result.embedding;
    },
  };
}
