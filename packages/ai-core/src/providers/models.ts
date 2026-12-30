import type { Experimental_VideoModelV4 } from '@ai-sdk/provider';
import type { EmbeddingModel, ImageModel, LanguageModel } from 'ai';
import type * as z from 'zod';
import {
  embeddingProviderIdSchema,
  imageProviderIdSchema,
  languageProviderIdSchema,
  videoProviderIdSchema,
} from './provider-ids';
import type { ProviderId } from './provider-ids';
import { listMissingProviderEnvVars } from './provider-env-vars';
import { getProviderRegistry } from './registry';

export interface ModelRequest {
  provider: string;
  model: string;
}

interface ParsedModelRequest<Id extends ProviderId> {
  providerId: Id;
  model: string;
}

/** Throws for an unknown provider, and for one that would get a request it isn't set up for. */
function parseModelRequest<Id extends ProviderId>(
  providerIdSchema: z.ZodType<Id>,
  { provider, model }: ModelRequest,
): ParsedModelRequest<Id> {
  const parsed = providerIdSchema.safeParse(provider);
  if (!parsed.success) {
    throw new Error(`Unsupported provider: ${provider}`);
  }
  const missing = listMissingProviderEnvVars(parsed.data);
  if (missing.length > 0) {
    throw new Error(`Provider "${parsed.data}" is not configured. Set ${missing.join(', ')}`);
  }
  return { providerId: parsed.data, model };
}

export function getLanguageModel(request: ModelRequest): LanguageModel {
  const { providerId, model } = parseModelRequest(languageProviderIdSchema, request);
  return getProviderRegistry().languageModel(`${providerId}:${model}`);
}

export function getImageModel(request: ModelRequest): ImageModel {
  const { providerId, model } = parseModelRequest(imageProviderIdSchema, request);
  return getProviderRegistry().imageModel(`${providerId}:${model}`);
}

export function getVideoModel(request: ModelRequest): Experimental_VideoModelV4 {
  const { providerId, model } = parseModelRequest(videoProviderIdSchema, request);
  return getProviderRegistry().videoModel(`${providerId}:${model}`);
}

export function getEmbeddingModel(request: ModelRequest): EmbeddingModel {
  const { providerId, model } = parseModelRequest(embeddingProviderIdSchema, request);
  return getProviderRegistry().embeddingModel(`${providerId}:${model}`);
}
