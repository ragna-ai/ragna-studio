import type { GenerateImagesInput, GenImageDto } from '@repo/ai';
import { imageGenProviders, requestGenImages } from '@repo/ai';
import type { GenImageWithMedia } from '@repo/database';
import {
  deleteGenImageByIdAndWorkspaceId,
  getAiModelById,
  getGenImageByIdAndWorkspaceId,
  getGenImageCountByWorkspaceId,
  getGenImageReferenceMediaIds,
  getGenImagesByWorkspaceId,
} from '@repo/database';
import type { AiModel, GenImageReferenceOrigin } from '@repo/database/schema';
import { logger } from '@repo/logger';
import { deleteMediaIfUnreferenced } from '@repo/media';
import { tryCatch } from '@repo/utils';
import {
  BadRequestException,
  InternalServerErrorException,
  NotFoundException,
} from '../exceptions';
import type { UploadedImageInput } from './media.service';
import { getOwnedImageMedia, storeWorkspaceImageInput } from './media.service';

const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 10;

export type GenImageReferenceInput =
  | { origin: 'genImage'; genImageId: string }
  | { origin: 'upload'; mediaId: string };

/** Resolved back into GenerateImagesInput before requestGenImages. */
export type GenerateImagesForWorkspaceInput = Omit<
  GenerateImagesInput,
  'provider' | 'model' | 'referenceImages'
> & {
  aiModelId: string;
  referenceImages?: GenImageReferenceInput[];
};

export interface ListGenImagesResult {
  genImages: GenImageWithMedia[];
  meta: { totalCount: number };
}

export async function listGenImages({
  workspaceId,
  page,
  limit,
  sort,
}: {
  workspaceId: string;
  page?: number | null;
  limit?: number | null;
  sort?: 'asc' | 'desc';
}): Promise<ListGenImagesResult> {
  const resolvedPage = page && page > 0 ? page : DEFAULT_PAGE;
  const resolvedLimit = limit && limit > 0 ? limit : DEFAULT_LIMIT;
  const offset = (resolvedPage - 1) * resolvedLimit;

  const { error, data: records } = await tryCatch(() =>
    getGenImagesByWorkspaceId({ workspaceId, limit: resolvedLimit, offset, sort }),
  );

  if (error !== null || !records) {
    logger.error('Failed to list generated images', error);
    throw new InternalServerErrorException('Failed to list generated images');
  }

  // Same filter as the list query.
  const { error: countError, data: totalCount } = await tryCatch(() =>
    getGenImageCountByWorkspaceId({ workspaceId }),
  );

  if (countError !== null || totalCount === null) {
    logger.error('Failed to count generated images', countError);
    throw new InternalServerErrorException('Failed to count generated images');
  }

  return { genImages: records, meta: { totalCount } };
}

/** Referenced media may be shared, so only unreferenced media is removed. */
export async function deleteGenImage({
  workspaceId,
  genImageId,
}: {
  workspaceId: string;
  genImageId: string;
}): Promise<void> {
  // Read before the delete cascades the reference rows away.
  const { error: refError, data: referenceMediaIds } = await tryCatch(() =>
    getGenImageReferenceMediaIds({ genImageId }),
  );

  if (refError !== null || referenceMediaIds === null) {
    logger.error('Failed to load generated image references', refError);
    throw new InternalServerErrorException('Failed to delete generated image');
  }

  const { error, data: deleted } = await tryCatch(() =>
    deleteGenImageByIdAndWorkspaceId({ id: genImageId, workspaceId }),
  );

  if (error !== null) {
    logger.error('Failed to delete generated image', error);
    throw new InternalServerErrorException('Failed to delete generated image');
  }

  if (!deleted) {
    throw new NotFoundException('Generated image not found');
  }

  // A pending or failed row has no media.
  const mediaIds = [deleted.mediaId, ...referenceMediaIds].filter(
    (mediaId): mediaId is string => mediaId !== null,
  );

  await deleteMediaIfUnreferenced({ mediaIds });
}

// ai_models.provider is free text, so check it here.
function isImageGenProvider(provider: string): provider is GenerateImagesInput['provider'] {
  return (imageGenProviders as readonly string[]).includes(provider);
}

/** A bad provider on an image model is a data problem, so 500 not 400. */
function assertImageGenProvider(provider: string): GenerateImagesInput['provider'] {
  if (isImageGenProvider(provider)) {
    return provider;
  }

  logger.error('Image model has an unsupported provider', { provider });
  throw new InternalServerErrorException('Image model has an unsupported provider');
}

/** Missing and wrong-modality rows both 404. */
async function loadImageAiModel(aiModelId: string): Promise<AiModel> {
  const { error, data: aiModel } = await tryCatch(() => getAiModelById({ aiModelId }));

  if (error !== null) {
    logger.error('Failed to load AI model', error);
    throw new InternalServerErrorException('Failed to load AI model');
  }

  if (!aiModel || aiModel.modality !== 'image') {
    throw new NotFoundException('Image model not found');
  }

  return aiModel;
}

/** Fail closed: an absent or false flag rejects the field. */
function assertCapabilitiesSupportRequest({
  aiModel,
  seed,
  negativePrompt,
  referenceImages,
}: {
  aiModel: AiModel;
  seed?: number;
  negativePrompt?: string;
  referenceImages?: GenImageReferenceInput[];
}): void {
  const { capabilities, model } = aiModel;

  if (negativePrompt !== undefined && !capabilities.supportsNegativePrompt) {
    throw new BadRequestException(`negativePrompt is not supported by model "${model}"`);
  }

  if (seed !== undefined && !capabilities.supportsSeed) {
    throw new BadRequestException(`seed is not supported by model "${model}"`);
  }

  if (!referenceImages || referenceImages.length === 0) {
    return;
  }

  if (!capabilities.supportsReferenceImages) {
    throw new BadRequestException(`referenceImages is not supported by model "${model}"`);
  }

  const maxReferenceImages = capabilities.maxReferenceImages ?? 0;

  if (referenceImages.length > maxReferenceImages) {
    throw new BadRequestException(
      `referenceImages exceeds the limit of ${maxReferenceImages} for model "${model}"`,
    );
  }
}

interface ResolvedReferenceImage {
  origin: GenImageReferenceOrigin;
  mediaId: string;
  storageKey: string;
}

/** Workspace-scoped, so another workspace's image can't be used. */
async function resolveReferenceImage({
  reference,
  userId,
  workspaceId,
}: {
  reference: GenImageReferenceInput;
  userId: string;
  workspaceId: string;
}): Promise<ResolvedReferenceImage> {
  if (reference.origin === 'upload') {
    const mediaRow = await getOwnedImageMedia({ userId, workspaceId, mediaId: reference.mediaId });
    return { origin: 'upload', mediaId: mediaRow.id, storageKey: mediaRow.storageKey };
  }

  const { error, data: genImage } = await tryCatch(() =>
    getGenImageByIdAndWorkspaceId({ id: reference.genImageId, workspaceId }),
  );

  if (error !== null) {
    logger.error('Failed to load reference image', error);
    throw new InternalServerErrorException('Failed to load reference image');
  }

  // A pending or failed row has nothing to condition on.
  if (!genImage || !genImage.mediaId || !genImage.media) {
    throw new NotFoundException('Reference image not found in this workspace');
  }

  return { origin: 'genImage', mediaId: genImage.mediaId, storageKey: genImage.media.storageKey };
}

/** Order matters to the image providers; Promise.all keeps it. */
async function resolveReferenceImages({
  referenceImages,
  userId,
  workspaceId,
}: {
  referenceImages?: GenImageReferenceInput[];
  userId: string;
  workspaceId: string;
}): Promise<ResolvedReferenceImage[] | undefined> {
  if (!referenceImages || referenceImages.length === 0) {
    return undefined;
  }

  return Promise.all(
    referenceImages.map((reference) => resolveReferenceImage({ reference, userId, workspaceId })),
  );
}

// Messages starting with "Provider " are capability violations (400).
function isCapabilityViolationError(error: Error): boolean {
  return error.message.startsWith('Provider ');
}

/** Only enqueues; the worker renders. */
export async function generateImagesForWorkspace({
  userId,
  workspaceId,
  input,
}: {
  userId: string;
  workspaceId: string;
  input: GenerateImagesForWorkspaceInput;
}): Promise<GenImageDto[]> {
  const {
    aiModelId,
    referenceImages,
    prompt,
    resolution,
    aspectRatio,
    n,
    seed,
    negativePrompt,
    visibleWatermark,
  } = input;

  const aiModel = await loadImageAiModel(aiModelId);

  assertCapabilitiesSupportRequest({
    aiModel,
    seed,
    negativePrompt,
    referenceImages,
  });

  const resolvedReferenceImages = await resolveReferenceImages({
    referenceImages,
    userId,
    workspaceId,
  });
  const provider = assertImageGenProvider(aiModel.provider);

  const { error, data: created } = await tryCatch(() =>
    requestGenImages({
      prompt,
      resolution,
      aspectRatio,
      n,
      seed,
      negativePrompt,
      visibleWatermark,
      provider,
      model: aiModel.model,
      referenceImages: resolvedReferenceImages,
      userId,
      workspaceId,
    }),
  );

  if (error !== null || !created) {
    if (error !== null && isCapabilityViolationError(error)) {
      throw new BadRequestException(error.message);
    }

    logger.error('Failed to request image generation', error);
    throw new InternalServerErrorException('Failed to request image generation');
  }

  return created;
}

export async function uploadGenImageReference({
  workspaceId,
  file,
}: {
  workspaceId: string;
  file: File;
}): Promise<UploadedImageInput> {
  return storeWorkspaceImageInput({ workspaceId, file });
}
