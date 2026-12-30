import { getEmbeddingModel } from '@repo/ai-core';
import { config, EMBEDDING_PROFILE_IDS } from '@repo/config';
import { embed, embedMany } from 'ai';
import * as z from 'zod';
import { embedInBatches } from './embedder';
import type { Embedder } from './embedder';

export const embeddingProfileIdSchema = z.enum(EMBEDDING_PROFILE_IDS);
export type EmbeddingProfileId = z.infer<typeof embeddingProfileIdSchema>;

export interface EmbeddingProfile {
  id: EmbeddingProfileId;
  model: string;
  dimensions: number;
  /** Put before the query text, for models trained with an instruction. */
  queryPrefix?: string;
  /** Put before each passage text. */
  documentPrefix?: string;
}

const OPENAI_DEFAULTS = { model: 'text-embedding-3-small', dimensions: 1536 };
const MISTRAL_DEFAULTS = { model: 'mistral-embed', dimensions: 1024 };

/** The profile the installation is configured for. Config validation already guarantees the openai-compatible keys. */
export function getConfiguredEmbeddingProfile(): EmbeddingProfile {
  const id = embeddingProfileIdSchema.parse(config.embeddingProfile);
  const defaults = id === 'mistral' ? MISTRAL_DEFAULTS : OPENAI_DEFAULTS;
  return {
    id,
    model: config.embeddingModel || defaults.model,
    dimensions: config.embeddingDimensions ?? defaults.dimensions,
  };
}

/** Calls the profile's provider. Prefixes are the engine's job: this embeds the text it is given. */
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
