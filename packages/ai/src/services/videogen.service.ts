import {
  bflEnhanceOptions,
  bflVideoOptions,
  extractDraftCacheUrl,
  getVideoModel,
  resolveVertexAspectRatio,
  resolveVertexResolution,
  videoProviderIdSchema,
  videoResolutions,
  vertexVideoOptions,
} from '@repo/ai-core';
import { config } from '@repo/config';
import type {
  GenVideo,
  GenVideoAspectRatio,
  GenVideoResolution,
  GenVideoWithMedia,
  Media,
} from '@repo/database';
import {
  createGenVideoRecord as insertGenVideoRecord,
  createMedia,
  getDefaultAiModelByModality,
  getEnhanceForGenVideo,
  getGenVideoById,
  updateGenVideoStatus,
} from '@repo/database';
import { logger } from '@repo/logger';
import {
  APPLY_VISIBLE_WATERMARK_JOB,
  GEN_VIDEO_JOB,
  genVideoJobSchema,
  queue,
  visibleWatermarkJobSchema,
} from '@repo/queue';
import {
  toPublicMediaUrl,
  downloadObjectBuffer,
  getVideoDraftBucketNameForUser,
  getVideoGenBucketNameForUser,
  uploadObjectBuffer,
} from '@repo/storage';
import { tryCatch } from '@repo/utils';
import type { GenerateVideoResult } from 'ai';
import { experimental_generateVideo as generateVideo } from 'ai';
import { randomUUID } from 'node:crypto';
import * as z from 'zod';
import { toUnlabeledPrefix } from './unlabeled-storage-key.service';

export const videoGenProviders = videoProviderIdSchema.options;
export type VideoGenProvider = (typeof videoGenProviders)[number];

/** Each provider accepts only some of these, see videoGenCapabilities. */
export const videoGenAspectRatios = [
  '21:9',
  '2:1',
  '16:9',
  '4:3',
  '1:1',
  '3:4',
  '9:16',
  'auto',
] as const;
export const videoGenResolutions = videoResolutions;

export interface VideoGenCapability {
  aspectRatios: readonly GenVideoAspectRatio[];
  resolutionsByAspectRatio: Partial<Record<GenVideoAspectRatio, readonly GenVideoResolution[]>>;
  durationRange: { min: number; max: number };
  supportsSeed: boolean;
  supportsNegativePrompt: boolean;
  supportsDraft: boolean;
}

export const videoGenCapabilities: Record<VideoGenProvider, VideoGenCapability> = {
  'google-vertex': {
    aspectRatios: ['16:9', '9:16'],
    // 1080p is only documented for 16:9; 9:16 stays at 720p.
    resolutionsByAspectRatio: {
      '16:9': ['720p', '1080p'],
      '9:16': ['720p'],
    },
    durationRange: { min: 4, max: 8 },
    supportsSeed: true,
    supportsNegativePrompt: true,
    supportsDraft: false,
  },
  bfl: {
    aspectRatios: ['21:9', '2:1', '16:9', '4:3', '1:1', '3:4', '9:16', 'auto'],
    resolutionsByAspectRatio: {
      '21:9': ['720p', '1080p'],
      '2:1': ['720p', '1080p'],
      '16:9': ['720p', '1080p'],
      '4:3': ['720p', '1080p'],
      '1:1': ['720p', '1080p'],
      '3:4': ['720p', '1080p'],
      '9:16': ['720p', '1080p'],
      auto: ['720p', '1080p'],
    },
    durationRange: { min: 5, max: 20 },
    supportsSeed: false,
    supportsNegativePrompt: false,
    supportsDraft: true,
  },
};

function resolveCapability(provider: string): VideoGenCapability {
  if (provider === 'google-vertex' || provider === 'bfl') {
    return videoGenCapabilities[provider];
  }

  throw new Error(`Unsupported video provider: ${provider}`);
}

export const generateVideoSchema = z.object({
  prompt: z.string().min(1).max(5000),
  provider: z.enum(videoGenProviders).optional(),
  model: z.string().min(1).max(255).optional(),
  aspectRatio: z.enum(videoGenAspectRatios).optional(),
  resolution: z.enum(videoGenResolutions).optional(),
  duration: z.number().int().min(4).max(20).optional(),
  generateAudio: z.boolean().optional(),
  seed: z.number().int().optional(),
  negativePrompt: z.string().max(5000).optional(),
  draft: z.boolean().optional(),
  // EU AI Act Art. 50(4) visible disclosure. Enhance rows copy it from the parent draft.
  visibleWatermark: z.boolean().optional(),
});

export type GenerateVideoInput = z.infer<typeof generateVideoSchema>;

// The user picked these values, so an unsupported combination is an error, never silently coerced.
function assertCapabilities(
  capability: VideoGenCapability,
  provider: string,
  input: Pick<GenerateVideoInput, 'aspectRatio' | 'duration' | 'seed' | 'negativePrompt' | 'draft'>,
): void {
  if (input.aspectRatio && !capability.aspectRatios.includes(input.aspectRatio)) {
    throw new Error(`Provider ${provider} does not support aspect ratio ${input.aspectRatio}`);
  }

  if (
    input.duration !== undefined &&
    (input.duration < capability.durationRange.min || input.duration > capability.durationRange.max)
  ) {
    throw new Error(
      `Provider ${provider} supports durations from ${capability.durationRange.min} to ${capability.durationRange.max} seconds`,
    );
  }

  if (input.seed !== undefined && !capability.supportsSeed) {
    throw new Error(`Provider ${provider} does not support a seed`);
  }

  if (input.negativePrompt !== undefined && !capability.supportsNegativePrompt) {
    throw new Error(`Provider ${provider} does not support a negative prompt`);
  }

  if (input.draft && !capability.supportsDraft) {
    throw new Error(`Provider ${provider} does not support draft mode`);
  }
}

type FrameInput = { frameOrigin: 'upload' | 'genImage'; frameMediaId: string };

type CreateGenVideoParams = GenerateVideoInput &
  Partial<FrameInput> & { userId: string; workspaceId: string };

export type GenVideoDto = {
  id: string;
  status: GenVideo['status'];
  prompt: string;
  error: string | null;
  isDraft: boolean;
  parentGenVideoId: string | null;
  visibleWatermark: boolean;
  videoUrl?: string;
  createdAt: Date;
};

function toGenVideoDto(record: GenVideo, media: Media | null = null): GenVideoDto {
  return {
    id: record.id,
    status: record.status,
    prompt: record.prompt,
    error: record.error,
    isDraft: record.isDraft,
    parentGenVideoId: record.parentGenVideoId,
    visibleWatermark: record.visibleWatermark,
    videoUrl: media ? toPublicMediaUrl(media.storageKey) : undefined,
    createdAt: record.createdAt,
  };
}

async function resolveVideoModel({
  provider,
  model,
}: {
  provider?: string;
  model?: string;
}): Promise<{ provider: string; model: string }> {
  if (provider && model) {
    return { provider, model };
  }

  const { error, data: defaultModel } = await tryCatch(() =>
    getDefaultAiModelByModality({ modality: 'video' }),
  );

  if (error !== null || !defaultModel) {
    logger.error('No video generation model available', { error });
    throw new Error('No video generation model available');
  }

  return { provider: defaultModel.provider, model: defaultModel.model };
}

/** Exported for workflow executors, which run the generation inline. */
export async function createGenVideoRecord(params: CreateGenVideoParams): Promise<GenVideo> {
  const {
    userId,
    workspaceId,
    prompt,
    negativePrompt,
    aspectRatio,
    resolution,
    duration,
    generateAudio,
    seed,
    draft,
    visibleWatermark,
    frameOrigin,
    frameMediaId,
  } = params;

  const { provider, model } = await resolveVideoModel(params);
  const capability = resolveCapability(provider);

  assertCapabilities(capability, provider, { aspectRatio, duration, seed, negativePrompt, draft });

  return insertGenVideoRecord({
    userId,
    workspaceId,
    status: 'pending',
    prompt,
    negativePrompt,
    provider,
    model,
    aspectRatio: aspectRatio ?? '16:9',
    resolution: resolution ?? '720p',
    duration: duration ?? capability.durationRange.min,
    generateAudio: generateAudio ?? true,
    seed,
    isDraft: draft ?? false,
    visibleWatermark: visibleWatermark ?? false,
    frameOrigin,
    frameMediaId,
  });
}

async function enqueueGenVideoJob(record: GenVideo): Promise<GenVideoDto> {
  const { error } = await tryCatch(() =>
    queue.genVideo().add(GEN_VIDEO_JOB, genVideoJobSchema.parse({ genVideoId: record.id })),
  );

  if (error === null) {
    return toGenVideoDto(record);
  }

  logger.error('Failed to enqueue gen-video job', { error, genVideoId: record.id });

  const failed = await updateGenVideoStatus({
    id: record.id,
    status: 'failed',
    error: 'Failed to enqueue video generation',
  });

  return toGenVideoDto(failed);
}

export async function requestGenVideo(params: CreateGenVideoParams): Promise<GenVideoDto> {
  const record = await createGenVideoRecord(params);

  return enqueueGenVideoJob(record);
}

/** One enhance per draft. BFL ignores the copied prompt and settings; the copy only serves the UI. */
export async function requestEnhanceGenVideo({
  genVideoId,
  userId,
  workspaceId,
}: {
  genVideoId: string;
  userId: string;
  workspaceId: string;
}): Promise<GenVideoDto> {
  const parent = await getGenVideoById({ id: genVideoId });

  if (!parent || parent.workspaceId !== workspaceId) {
    throw new Error(`Gen video ${genVideoId} not found in workspace ${workspaceId}`);
  }

  if (parent.provider !== 'bfl' || !parent.isDraft) {
    throw new Error(`Gen video ${genVideoId} is not a BFL draft`);
  }

  if (parent.status !== 'completed' || !parent.draftCacheKey) {
    throw new Error(`Gen video ${genVideoId} is not a completed draft`);
  }

  const existingEnhance = await getEnhanceForGenVideo({ parentGenVideoId: genVideoId });

  if (existingEnhance) {
    throw new Error(`Gen video ${genVideoId} already has a pending or completed enhance`);
  }

  const record = await insertGenVideoRecord({
    userId,
    workspaceId,
    status: 'pending',
    prompt: parent.prompt,
    negativePrompt: parent.negativePrompt,
    provider: parent.provider,
    model: parent.model,
    aspectRatio: parent.aspectRatio,
    resolution: parent.resolution,
    duration: parent.duration,
    generateAudio: parent.generateAudio,
    seed: parent.seed,
    // The badge is never sent to BFL, so the enhanced render needs its own.
    visibleWatermark: parent.visibleWatermark,
    frameOrigin: parent.frameOrigin,
    frameMediaId: parent.frameMediaId,
    isDraft: false,
    parentGenVideoId: parent.id,
  });

  return enqueueGenVideoJob(record);
}

interface UploadGeneratedVideoResult {
  storageKey: string;
  size: number;
}

// Storage keys are prefixed by the author, who may have been deleted mid-generation.
function requireAuthorId(record: Pick<GenVideoWithMedia, 'id' | 'userId'>): string {
  if (!record.userId) {
    throw new Error(`Gen video ${record.id} has no author left to store its output under`);
  }

  return record.userId;
}

// A labeled render goes under an internal key until the watermark job moves it.
async function uploadGeneratedVideo(
  record: Pick<GenVideoWithMedia, 'id' | 'userId' | 'visibleWatermark'>,
  video: { uint8Array: Uint8Array; mediaType?: string },
): Promise<UploadGeneratedVideoResult> {
  const userId = requireAuthorId(record);
  const buffer = Buffer.from(video.uint8Array);
  const { bucketName, prefix } = getVideoGenBucketNameForUser(userId);
  const keyPrefix = record.visibleWatermark ? toUnlabeledPrefix(prefix) : prefix;
  const key = `${keyPrefix}/${randomUUID()}.mp4`;

  await uploadObjectBuffer({
    bucketName,
    key,
    buffer,
    contentType: video.mediaType || 'video/mp4',
  });

  return { storageKey: key, size: buffer.byteLength };
}

/** BFL's draft bundle URL expires, so download it right away. */
async function persistDraftCache(
  userId: string,
  providerMetadata: GenerateVideoResult['providerMetadata'],
): Promise<string> {
  const draftCacheUrl = extractDraftCacheUrl(providerMetadata);

  if (!draftCacheUrl) {
    throw new Error('BFL draft completed with no draftCache URL');
  }

  const response = await fetch(draftCacheUrl);

  if (!response.ok) {
    throw new Error(`Failed to download draft cache bundle: ${response.status}`);
  }

  const buffer = Buffer.from(await response.arrayBuffer());
  const { bucketName, prefix } = getVideoDraftBucketNameForUser(userId);
  const key = `${prefix}/${randomUUID()}.bin`;

  await uploadObjectBuffer({
    bucketName,
    key,
    buffer,
    contentType: 'application/octet-stream',
  });

  return key;
}

export interface GenerateAndUploadVideoResult {
  storageKey: string;
  size: number;
  draftCacheKey: string | null;
}

async function downloadFrameImage(
  record: GenVideoWithMedia,
): Promise<{ image: Buffer; frameType: 'first_frame' }[] | undefined> {
  if (!record.frameMedia?.storageKey) {
    return undefined;
  }

  const { buffer } = await downloadObjectBuffer(
    record.frameMedia.bucket,
    record.frameMedia.storageKey,
  );

  return [{ image: buffer, frameType: 'first_frame' }];
}

/** No seed or negative prompt: BFL rejects them at request time. */
async function generateBflVideo(record: GenVideoWithMedia): Promise<GenerateAndUploadVideoResult> {
  const frameImages = await downloadFrameImage(record);
  const aspectRatio = record.aspectRatio ?? '16:9';
  const resolution = record.resolution ?? '720p';

  const result = await generateVideo({
    model: getVideoModel({ provider: record.provider, model: record.model }),
    prompt: record.prompt,
    duration: record.duration ?? undefined,
    generateAudio: record.generateAudio,
    frameImages,
    maxRetries: 0,
    providerOptions: bflVideoOptions({ resolution, aspectRatio, draft: record.isDraft }),
  });

  const [video] = result.videos;

  if (!video) {
    throw new Error('Video generation returned no videos');
  }

  const { storageKey, size } = await uploadGeneratedVideo(record, video);

  if (!record.isDraft) {
    return { storageKey, size, draftCacheKey: null };
  }

  const draftCacheKey = await persistDraftCache(requireAuthorId(record), result.providerMetadata);

  return { storageKey, size, draftCacheKey };
}

/** BFL ignores everything but the bundle, `prompt` is only there because the SDK requires it. */
async function generateEnhanceVideo(
  record: GenVideoWithMedia,
): Promise<GenerateAndUploadVideoResult> {
  if (!record.parentGenVideoId) {
    throw new Error(`Gen video ${record.id} has no parentGenVideoId to enhance`);
  }

  const parent = await getGenVideoById({ id: record.parentGenVideoId });

  if (!parent?.draftCacheKey) {
    throw new Error(`Parent draft ${record.parentGenVideoId} has no persisted draft cache`);
  }

  const { buffer } = await downloadObjectBuffer(config.s3ImagesBucketName, parent.draftCacheKey);

  const result = await generateVideo({
    model: getVideoModel({ provider: record.provider, model: record.model }),
    prompt: record.prompt,
    maxRetries: 0,
    providerOptions: bflEnhanceOptions(buffer.toString('base64')),
  });

  const [video] = result.videos;

  if (!video) {
    throw new Error('Video generation returned no videos');
  }

  const { storageKey, size } = await uploadGeneratedVideo(record, video);

  return { storageKey, size, draftCacheKey: null };
}

async function generateVertexVideo(
  record: GenVideoWithMedia,
): Promise<GenerateAndUploadVideoResult> {
  const frameImages = await downloadFrameImage(record);
  const aspectRatio = resolveVertexAspectRatio(record.aspectRatio ?? '16:9');
  const resolution = record.resolution ?? '720p';

  const result = await generateVideo({
    model: getVideoModel({ provider: record.provider, model: record.model }),
    prompt: record.prompt,
    aspectRatio,
    resolution: resolveVertexResolution(aspectRatio, resolution),
    duration: record.duration ?? undefined,
    generateAudio: record.generateAudio,
    seed: record.seed ?? undefined,
    frameImages,
    // A retry would re-render the whole clip at full cost.
    maxRetries: 0,
    providerOptions: vertexVideoOptions(record.negativePrompt),
  });

  const [video] = result.videos;

  if (!video) {
    throw new Error('Video generation returned no videos');
  }

  const { storageKey, size } = await uploadGeneratedVideo(record, video);

  return { storageKey, size, draftCacheKey: null };
}

async function generateAndUploadVideo(
  record: GenVideoWithMedia,
): Promise<GenerateAndUploadVideoResult> {
  requireAuthorId(record);

  if (record.parentGenVideoId) {
    return generateEnhanceVideo(record);
  }

  if (record.provider === 'bfl') {
    return generateBflVideo(record);
  }

  return generateVertexVideo(record);
}

export interface CompleteGenVideoParams {
  record: Pick<GenVideo, 'id' | 'workspaceId'>;
  storageKey: string;
  size: number;
  draftCacheKey: string | null;
  visibleWatermark: boolean;
}

export type RunGenVideoResult = GenVideo & { media: Media | null };

/** `visibleWatermark` is the actual outcome, not the request. */
export async function completeGenVideo({
  record,
  storageKey,
  size,
  draftCacheKey,
  visibleWatermark,
}: CompleteGenVideoParams): Promise<RunGenVideoResult> {
  const createdMedia = await createMedia({
    ownerWorkspaceId: record.workspaceId,
    bucket: config.s3ImagesBucketName,
    storageKey,
    filename: storageKey.split('/').pop() ?? storageKey,
    mimeType: 'video/mp4',
    size,
    origin: 'generated',
  });

  const updated = await updateGenVideoStatus({
    id: record.id,
    status: 'completed',
    mediaId: createdMedia.id,
    draftCacheKey,
    visibleWatermark,
  });

  return { ...updated, media: createdMedia };
}

export interface GenVideoCompleted {
  outcome: 'completed';
  video: RunGenVideoResult;
}

export interface GenVideoWatermarking {
  outcome: 'watermarking';
}

export type RunGenVideoOutcome = GenVideoCompleted | GenVideoWatermarking;

async function enqueueVisibleWatermarkForVideo(
  genVideoId: string,
  result: GenerateAndUploadVideoResult,
): Promise<void> {
  const data = visibleWatermarkJobSchema.parse({
    kind: 'video',
    genVideoId,
    storageKey: result.storageKey,
    mimeType: 'video/mp4',
    size: result.size,
    draftCacheKey: result.draftCacheKey,
  });

  await queue.visibleWatermark().add(APPLY_VISIBLE_WATERMARK_JOB, data, { attempts: 3 });
}

/** With a label, the row stays processing until the watermark job completes it. Notifications are the processors' job. */
export async function runGenVideo({
  genVideoId,
}: {
  genVideoId: string;
}): Promise<RunGenVideoOutcome> {
  const record = await getGenVideoById({ id: genVideoId });

  if (!record) {
    throw new Error(`Gen video ${genVideoId} not found`);
  }

  await updateGenVideoStatus({ id: genVideoId, status: 'processing' });

  const { error, data: result } = await tryCatch(() => generateAndUploadVideo(record));

  if (error !== null || !result) {
    logger.error('Video generation failed', { error, genVideoId });
    await updateGenVideoStatus({
      id: genVideoId,
      status: 'failed',
      error: error?.message ?? 'Video generation failed',
    });
    throw error ?? new Error('Video generation failed');
  }

  if (record.visibleWatermark) {
    const { error: enqueueError } = await tryCatch(() =>
      enqueueVisibleWatermarkForVideo(genVideoId, result),
    );

    if (enqueueError === null) {
      return { outcome: 'watermarking' };
    }

    logger.error('Failed to enqueue visible-watermark job, storing raw video', {
      error: enqueueError,
      genVideoId,
    });
  }

  const video = await completeGenVideo({
    record,
    storageKey: result.storageKey,
    size: result.size,
    draftCacheKey: result.draftCacheKey,
    visibleWatermark: false,
  });

  return { outcome: 'completed', video };
}
