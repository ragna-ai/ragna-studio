import type { GenerateVideoInput } from '@repo/ai';
import { requestEnhanceGenVideo, requestGenVideo } from '@repo/ai';
import type { GenVideoWithMedia } from '@repo/database';
import {
  deleteGenVideoByIdAndWorkspaceId,
  getGenImageByIdAndWorkspaceId,
  getGenVideoById,
  getGenVideoCountByWorkspaceId,
  getGenVideosByWorkspaceId,
} from '@repo/database';
import type { GenVideoFrameOrigin } from '@repo/database/schema';
import { logger } from '@repo/logger';
import { deleteMediaIfUnreferenced } from '@repo/media';
import { tryCatch } from '@repo/utils';
import {
  BadRequestException,
  ConflictException,
  InternalServerErrorException,
  NotFoundException,
} from '../exceptions';
import type { UploadedImageInput } from './media.service';
import { getOwnedImageMedia, storeWorkspaceImageInput } from './media.service';

const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 10;

export type GenVideoFrameInput =
  | { origin: 'genImage'; genImageId: string }
  | { origin: 'upload'; mediaId: string };

export interface ListGenVideosResult {
  genVideos: GenVideoWithMedia[];
  meta: { totalCount: number };
}

export async function listGenVideos({
  workspaceId,
  page,
  limit,
  sort,
}: {
  workspaceId: string;
  page?: number | null;
  limit?: number | null;
  sort?: 'asc' | 'desc';
}): Promise<ListGenVideosResult> {
  const resolvedPage = page && page > 0 ? page : DEFAULT_PAGE;
  const resolvedLimit = limit && limit > 0 ? limit : DEFAULT_LIMIT;
  const offset = (resolvedPage - 1) * resolvedLimit;

  const { error, data: records } = await tryCatch(() =>
    getGenVideosByWorkspaceId({ workspaceId, limit: resolvedLimit, offset, sort }),
  );

  if (error !== null || !records) {
    logger.error('Failed to list generated videos', error);
    throw new InternalServerErrorException('Failed to list generated videos');
  }

  // Same filter as the list query.
  const { error: countError, data: totalCount } = await tryCatch(() =>
    getGenVideoCountByWorkspaceId({ workspaceId }),
  );

  if (countError !== null || totalCount === null) {
    logger.error('Failed to count generated videos', countError);
    throw new InternalServerErrorException('Failed to count generated videos');
  }

  return { genVideos: records, meta: { totalCount } };
}

/** A genImage frame is looked up in the workspace, so another workspace's image can't be animated. */
async function resolveFrame({
  frame,
  userId,
  workspaceId,
}: {
  frame?: GenVideoFrameInput;
  userId: string;
  workspaceId: string;
}): Promise<{ frameOrigin?: GenVideoFrameOrigin; frameMediaId?: string }> {
  if (!frame) {
    return {};
  }

  if (frame.origin === 'upload') {
    const mediaRow = await getOwnedImageMedia({ userId, workspaceId, mediaId: frame.mediaId });
    return { frameOrigin: 'upload', frameMediaId: mediaRow.id };
  }

  const { error, data: genImage } = await tryCatch(() =>
    getGenImageByIdAndWorkspaceId({ id: frame.genImageId, workspaceId }),
  );

  if (error !== null) {
    logger.error('Failed to load frame image', error);
    throw new InternalServerErrorException('Failed to load frame image');
  }

  // A pending or failed row has no frame to animate.
  if (!genImage || !genImage.mediaId) {
    throw new NotFoundException('Frame image not found in this workspace');
  }

  return { frameOrigin: 'genImage', frameMediaId: genImage.mediaId };
}

// These messages all start with "Provider ": a bad request (400), not a server error.
function isCapabilityViolationError(error: Error): boolean {
  return error.message.startsWith('Provider ');
}

/** Only enqueues. The row is re-read because the DTO lacks fields of the response. */
export async function generateVideoForWorkspace({
  userId,
  workspaceId,
  input,
}: {
  userId: string;
  workspaceId: string;
  input: GenerateVideoInput & { frame?: GenVideoFrameInput };
}): Promise<GenVideoWithMedia> {
  const {
    frame,
    prompt,
    provider,
    model,
    aspectRatio,
    resolution,
    duration,
    generateAudio,
    seed,
    negativePrompt,
    draft,
    visibleWatermark,
  } = input;

  const { frameOrigin, frameMediaId } = await resolveFrame({ frame, userId, workspaceId });

  const { error, data: created } = await tryCatch(() =>
    requestGenVideo({
      prompt,
      provider,
      model,
      aspectRatio,
      resolution,
      duration,
      generateAudio,
      seed,
      negativePrompt,
      draft,
      visibleWatermark,
      frameOrigin,
      frameMediaId,
      userId,
      workspaceId,
    }),
  );

  if (error !== null || !created) {
    if (error !== null && isCapabilityViolationError(error)) {
      throw new BadRequestException(error.message);
    }

    logger.error('Failed to request video generation', error);
    throw new InternalServerErrorException('Failed to request video generation');
  }

  const { error: loadError, data: record } = await tryCatch(() =>
    getGenVideoById({ id: created.id }),
  );

  if (loadError !== null || !record) {
    logger.error('Failed to load the created gen video', loadError);
    throw new InternalServerErrorException('Failed to request video generation');
  }

  return record;
}

// @repo/ai throws plain Errors, so match by message: 404, 400 or 409.
function isEnhanceTargetNotFoundError(error: Error): boolean {
  return error.message.includes('not found in workspace');
}

function isEnhanceAlreadyExistsError(error: Error): boolean {
  return error.message.includes('already has a pending or completed enhance');
}

function isNotEnhanceableDraftError(error: Error): boolean {
  return (
    error.message.includes('is not a BFL draft') ||
    error.message.includes('is not a completed draft')
  );
}

/** The row is re-read because the DTO lacks fields of the response. */
export async function enhanceGenVideoForWorkspace({
  genVideoId,
  userId,
  workspaceId,
}: {
  genVideoId: string;
  userId: string;
  workspaceId: string;
}): Promise<GenVideoWithMedia> {
  const { error, data: enhanced } = await tryCatch(() =>
    requestEnhanceGenVideo({ genVideoId, userId, workspaceId }),
  );

  if (error !== null || !enhanced) {
    if (error !== null && isEnhanceTargetNotFoundError(error)) {
      throw new NotFoundException(error.message);
    }

    if (error !== null && isEnhanceAlreadyExistsError(error)) {
      throw new ConflictException(error.message);
    }

    if (error !== null && isNotEnhanceableDraftError(error)) {
      throw new BadRequestException(error.message);
    }

    logger.error('Failed to request video enhance', error);
    throw new InternalServerErrorException('Failed to request video enhance');
  }

  const { error: loadError, data: record } = await tryCatch(() =>
    getGenVideoById({ id: enhanced.id }),
  );

  if (loadError !== null || !record) {
    logger.error('Failed to load the created enhance gen video', loadError);
    throw new InternalServerErrorException('Failed to request video enhance');
  }

  return record;
}

/** A shared frame image survives while referenced. Either mediaId may be null. */
export async function deleteGenVideo({
  workspaceId,
  genVideoId,
}: {
  workspaceId: string;
  genVideoId: string;
}): Promise<void> {
  const { error, data: deleted } = await tryCatch(() =>
    deleteGenVideoByIdAndWorkspaceId({ id: genVideoId, workspaceId }),
  );

  if (error !== null) {
    logger.error('Failed to delete generated video', error);
    throw new InternalServerErrorException('Failed to delete generated video');
  }

  if (!deleted) {
    throw new NotFoundException('Generated video not found');
  }

  const mediaIds = [deleted.mediaId, deleted.frameMediaId].filter(
    (mediaId): mediaId is string => mediaId !== null,
  );

  await deleteMediaIfUnreferenced({ mediaIds });
}

/** Stored ahead of the request, which references it by mediaId. */
export async function uploadGenVideoFrame({
  workspaceId,
  file,
}: {
  workspaceId: string;
  file: File;
}): Promise<UploadedImageInput> {
  return storeWorkspaceImageInput({ workspaceId, file });
}
