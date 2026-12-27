import { getAllAiModels } from '@repo/database';
import type { AiModel } from '@repo/database/schema';
import { tryCatch } from '@repo/utils';
import { NotFoundException } from '../exceptions';

export interface AiModelProvider {
  id: string;
  displayName: string;
}

export interface AiModelList {
  models: AiModel[];
  providers: AiModelProvider[];
}

export async function listAiModels(): Promise<AiModelList> {
  const { error, data: models } = await tryCatch(() => getAllAiModels());

  if (error !== null || !models) {
    throw new NotFoundException('AI Models not found');
  }

  const uniqueProviders = Array.from(new Set(models.map((model) => model.provider)));

  const providers = uniqueProviders.map((provider) => ({
    id: provider,
    displayName: provider.charAt(0).toUpperCase() + provider.slice(1),
  }));

  return { models, providers };
}
