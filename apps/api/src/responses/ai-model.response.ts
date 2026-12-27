import type { AiModel } from '@repo/database/schema';
import type { AiModelList, AiModelProvider } from '../services/ai-model.service';

export interface AiModelDto {
  id: string;
  provider: string;
  model: string;
  modality: AiModel['modality'];
  family: AiModel['family'];
  size: AiModel['size'];
  displayName: string;
  description: string;
  capabilities: AiModel['capabilities'];
  meta: AiModel['meta'];
  pricing: AiModel['pricing'];
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
}

export interface AiModelProviderDto {
  id: string;
  displayName: string;
}

export interface AiModelListResponse {
  models: AiModelDto[];
  providers: AiModelProviderDto[];
}

export function toAiModelDto(aiModel: AiModel): AiModelDto {
  return {
    id: aiModel.id,
    provider: aiModel.provider,
    model: aiModel.model,
    modality: aiModel.modality,
    family: aiModel.family,
    size: aiModel.size,
    displayName: aiModel.displayName,
    description: aiModel.description,
    capabilities: aiModel.capabilities,
    meta: aiModel.meta,
    pricing: aiModel.pricing,
    createdAt: aiModel.createdAt,
    updatedAt: aiModel.updatedAt,
    deletedAt: aiModel.deletedAt,
  };
}

function toAiModelProviderDto(provider: AiModelProvider): AiModelProviderDto {
  return { id: provider.id, displayName: provider.displayName };
}

export function toAiModelListResponse({ models, providers }: AiModelList): AiModelListResponse {
  return { models: models.map(toAiModelDto), providers: providers.map(toAiModelProviderDto) };
}
