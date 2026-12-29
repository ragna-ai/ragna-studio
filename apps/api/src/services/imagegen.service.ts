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

/**
 * The HTTP body swaps generateImagesSchema's provider + model pair for a
 * single aiModelId, and its resolved-storage-key referenceImages for the
 * origin/id union above (validation/gen-image.schema.ts). Both get resolved
 * back into GenerateImagesInput's shape before calling requestGenImages.
 */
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

/**
 * [GET] /workspace/:workspaceId/gen-image
 * Lists a workspace's generated images, newest first by default.
 */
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

  // Same filter as the list query above, so meta.totalCount matches it exactly.
  const { error: countError, data: totalCount } = await tryCatch(() =>
    getGenImageCountByWorkspaceId({ workspaceId }),
  );

  if (countError !== null || totalCount === null) {
    logger.error('Failed to count generated images', countError);
    throw new InternalServerErrorException('Failed to count generated images');
  }

  return { genImages: records, meta: { totalCount } };
}

/**
 * [DELETE] /workspace/:workspaceId/gen-image/:genImageId
 * Deletes the row (its gen_image_reference links cascade with it), then
 * refcount-deletes the output media and every referenced media:
 * a reference may still
 * be shared by a sibling row from the same batch request, another gen_images
 * row entirely, or a social post, so only a zero reference count actually
 * removes the R2 object.
 */
export async function deleteGenImage({
  workspaceId,
  genImageId,
}: {
  workspaceId: string;
  genImageId: string;
}): Promise<void> {
  // Read before deleting: the delete below cascades gen_image_reference rows
  // away, so their media ids must be collected first (gen-image.repo.ts).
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

  // deleted.mediaId is null for a pending/processing/failed row:
  // nothing to
  // refcount-delete for those, same filter as videogen's deleteGenVideo.
  const mediaIds = [deleted.mediaId, ...referenceMediaIds].filter(
    (mediaId): mediaId is string => mediaId !== null,
  );

  await deleteMediaIfUnreferenced({ mediaIds });
}

// Not exported from @repo/ai (it's a private guard for imagen.service.ts's
// own provider param), so a request-time equivalent lives here: an
// ai_models row is free-text on provider/model, but requestGenImages only
// accepts the three providers it knows how to call.
function isImageGenProvider(provider: string): provider is GenerateImagesInput['provider'] {
  return (imageGenProviders as readonly string[]).includes(provider);
}

/**
 * Narrows an ai_models row's free-text provider down to the literal union
 * requestGenImages expects, or 500s. A right-modality image row with a
 * provider outside imageGenProviders is a seed/data problem, not something
 * the caller did wrong, so it isn't a 400.
 */
function assertImageGenProvider(provider: string): GenerateImagesInput['provider'] {
  if (isImageGenProvider(provider)) {
    return provider;
  }

  logger.error('Image model has an unsupported provider', { provider });
  throw new InternalServerErrorException('Image model has an unsupported provider');
}

/**
 * Loads the ai_models row a generate request names and guards it down to
 * "usable as an image model": missing rows and wrong-modality rows (e.g. a
 * text or video model id) both 404, since neither is a valid image model
 * from the caller's point of view.
 */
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

/**
 * Server-side half of the capability gating the form applies client-side:
 * fail closed, so a flag that is absent,
 * null or false means the field is rejected rather than silently dropped.
 * Naming both the field and the model in the message keeps a hand-crafted
 * request as debuggable as a UI-driven one.
 */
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

/**
 * Resolves one reference entry into the mediaId/storageKey pair
 * requestGenImages (@repo/ai) expects: mediaId to link once the output rows
 * exist, storageKey to download the bytes to condition the generation on. A
 * 'genImage' entry is a workspace-scoped lookup so a caller can't condition
 * on another workspace's image.
 */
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

  // mediaId/media are null for a pending/processing/failed row:
  // a generation that
  // hasn't produced an object yet has nothing to condition on, so it's
  // rejected the same as a genImageId that doesn't exist at all.
  if (!genImage || !genImage.mediaId || !genImage.media) {
    throw new NotFoundException('Reference image not found in this workspace');
  }

  return { origin: 'genImage', mediaId: genImage.mediaId, storageKey: genImage.media.storageKey };
}

/**
 * Resolves every reference entry independently, so 'upload' and 'genImage'
 * origins can be mixed in one request. Promise.all keeps each result at the
 * same index as its input regardless of resolution order, which matters
 * here: reference order is meaningful to the image providers.
 */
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

// Mirrors videogen.service.ts's isCapabilityViolationError: any @repo/ai
// error message starting with "Provider " is a capability violation, not an
// infra failure, and maps to 400 like assertCapabilitiesSupportRequest's own
// checks above. imagen.service.ts throws no such error today (its
// capability gating happens entirely in assertCapabilitiesSupportRequest,
// before any row is inserted), but keeping the same convention here means a
// future provider-side check added there surfaces correctly without another
// API-layer change.
function isCapabilityViolationError(error: Error): boolean {
  return error.message.startsWith('Provider ');
}

/**
 * [POST] /workspace/:workspaceId/gen-image
 * Requests image generation from a prompt: inserts pending rows and
 * enqueues the render job (requestGenImages in @repo/ai), then responds
 * immediately. The worker (gen-images.processor.ts) does the slow part; no
 * await, no timeout mapping.
 * Mirrors generateVideoForWorkspace's shape.
 */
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

/**
 * [POST] /workspace/:workspaceId/gen-image/reference-upload
 * Stores a reference image as a workspace media row ahead of a generate
 * request, which then references it by mediaId.
 */
export async function uploadGenImageReference({
  workspaceId,
  file,
}: {
  workspaceId: string;
  file: File;
}): Promise<UploadedImageInput> {
  return storeWorkspaceImageInput({ workspaceId, file });
}
