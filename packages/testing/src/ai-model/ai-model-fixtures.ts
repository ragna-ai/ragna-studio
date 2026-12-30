import type { AiModelCapabilities } from '@repo/database/schema';
import { createAiModel } from '@repo/database';
import { assertConnectedToTestDatabase } from '../db/db-guard';

export interface SeedImageAiModelParams {
  provider?: 'bfl' | 'google-vertex' | 'openai';
  model?: string;
  displayName?: string;
  capabilities?: AiModelCapabilities;
}

export interface SeedImageAiModelResult {
  aiModelId: string;
  provider: string;
  model: string;
}

// All capabilities on, so a test only turns one off.
const defaultCapabilities: AiModelCapabilities = {
  canGenerateImage: true,
  supportsSeed: true,
  supportsNegativePrompt: true,
  supportsReferenceImages: true,
  maxReferenceImages: 4,
};

/** No pricing: imagegen isn't credit-gated yet. */
export async function seedImageAiModel(
  params: SeedImageAiModelParams = {},
): Promise<SeedImageAiModelResult> {
  await assertConnectedToTestDatabase();

  const provider = params.provider ?? 'bfl';
  const model = params.model ?? `test-image-model-${crypto.randomUUID()}`;

  const aiModel = await createAiModel({
    provider,
    model,
    modality: 'image',
    family: 'diffusion',
    size: 'medium',
    displayName: params.displayName ?? 'Test Image Model',
    description: 'Seeded by packages/testing for imagegen tests.',
    pricing: null,
    capabilities: params.capabilities ?? defaultCapabilities,
    meta: {},
  });

  return { aiModelId: aiModel.id, provider, model };
}
