import type { Experimental_VideoModelV4 } from '@ai-sdk/provider';
import type { EmbeddingModel, ImageModel, LanguageModel } from 'ai';
import type * as z from 'zod';
import {
  embeddingProviderIdSchema,
  imageProviderIdSchema,
  languageProviderIdSchema,
  videoProviderIdSchema,
} from './provider-ids';
import { getProviderRegistry } from './registry';

export interface ModelRequest {
  provider: string;
  model: string;
}

interface ParsedModelRequest<Id extends string> {
  providerId: Id;
  model: string;
}

function parseModelRequest<Id extends string>(
  providerIdSchema: z.ZodType<Id>,
  { provider, model }: ModelRequest,
): ParsedModelRequest<Id> {
  const parsed = providerIdSchema.safeParse(provider);
  if (!parsed.success) {
    throw new Error(`Unsupported provider: ${provider}`);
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
