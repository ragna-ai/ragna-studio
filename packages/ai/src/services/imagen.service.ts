import {
  getImageCallOptions,
  getImageModel,
  imageAspectRatios,
  imageProviderIdSchema,
  imageResolutions,
} from '@repo/ai-core';
import { config } from '@repo/config';
import type { GenImage, GenImageWithMedia, Media } from '@repo/database';
import {
  createGenImageRecords,
  createGenImageReferences,
  createMedia,
  getDefaultAiModelByModality,
  getGenImageRowsByIds,
  updateGenImageStatus,
  updateGenImageStatusByIds,
} from '@repo/database';
import type { AiModel, GenImageReferenceOrigin } from '@repo/database/schema';
import { logger } from '@repo/logger';
import {
  APPLY_VISIBLE_WATERMARK_JOB,
  GEN_IMAGES_JOB,
  genImagesJobSchema,
  queue,
  visibleWatermarkJobSchema,
} from '@repo/queue';
import {
  toPublicMediaUrl,
  downloadObjectBuffer,
  getImgGenBucketNameForUser,
  uploadObjectBuffer,
} from '@repo/storage';
import { tryCatch } from '@repo/utils';
import { generateImage } from 'ai';
import { randomUUID } from 'node:crypto';
import * as z from 'zod';
import { toUnlabeledPrefix } from './unlabeled-storage-key.service';

export const imageGenProviders = imageProviderIdSchema.options;
export const imageGenAspectRatios = imageAspectRatios;
export const imageGenResolutions = imageResolutions;

/** Takes resolved storage keys: the API resolves genImageId before calling in. */
export const generateImagesSchema = z.object({
  prompt: z.string().min(1).max(5000),
  provider: z.enum(imageGenProviders),
  model: z.string().min(1).max(255),
  resolution: z.enum(imageGenResolutions).optional(),
  aspectRatio: z.enum(imageGenAspectRatios).optional(),
  n: z.number().int().min(1).max(4).optional(),
  seed: z.number().int().optional(),
  negativePrompt: z.string().max(5000).optional(),
  // `storageKey` conditions the generation, `mediaId` is recorded in gen_image_reference.
  referenceImages: z
    .array(
      z.object({
        origin: z.enum(['upload', 'genImage']),
        mediaId: z.string().min(1),
        storageKey: z.string().min(1),
      }),
    )
    .max(4)
    .optional(),
  // EU AI Act Art. 50(4) visible disclosure, applied by the watermark job.
  visibleWatermark: z.boolean().optional(),
});

export type GenerateImagesInput = z.infer<typeof generateImagesSchema>;

type AspectRatio = NonNullable<GenerateImagesInput['aspectRatio']>;
type ImageResolution = NonNullable<GenerateImagesInput['resolution']>;

type CreateImageParams = GenerateImagesInput & { userId: string; workspaceId: string };

type GenerateImageParams = Parameters<typeof generateImage>[0];

type GenImageReferenceDto = { origin: GenImageReferenceOrigin; imgUrl: string };

export type GenImageDto = {
  id: string;
  status: GenImage['status'];
  error: string | null;
  prompt: string;
  createdAt: Date;
  aspectRatio: string | null;
  resolution: string | null;
  seed: number | null;
  negativePrompt: string | null;
  visibleWatermark: boolean;
  provider: string;
  model: string;
  referenceImages: GenImageReferenceDto[];
  imgUrl?: string;
};

function toGenImageDto(
  record: GenImage,
  media: Media | null,
  referenceImageDtos: GenImageReferenceDto[],
): GenImageDto {
  return {
    id: record.id,
    status: record.status,
    error: record.error,
    prompt: record.prompt,
    createdAt: record.createdAt,
    aspectRatio: record.aspectRatio,
    resolution: record.resolution,
    seed: record.seed,
    negativePrompt: record.negativePrompt,
    visibleWatermark: record.visibleWatermark,
    provider: record.provider,
    model: record.model,
    referenceImages: referenceImageDtos,
    imgUrl: media ? toPublicMediaUrl(media.storageKey) : undefined,
  };
}

function buildReferenceImageDtos(
  referenceImages: GenerateImagesInput['referenceImages'],
): GenImageReferenceDto[] {
  return (referenceImages ?? []).map((reference) => ({
    origin: reference.origin,
    imgUrl: toPublicMediaUrl(reference.storageKey),
  }));
}

/** One batch shares prompt, settings and references across its rows. */
export async function createGenImageBatch(params: CreateImageParams): Promise<GenImageWithMedia[]> {
  const {
    userId,
    workspaceId,
    prompt,
    provider,
    model,
    resolution = '1K',
    aspectRatio = '1:1',
    n = 1,
    seed,
    negativePrompt,
    referenceImages,
    visibleWatermark = false,
  } = params;

  const records = await createGenImageRecords(
    Array.from({ length: n }, () => ({
      userId,
      workspaceId,
      status: 'pending',
      mediaId: null,
      prompt,
      provider,
      model,
      aspectRatio,
      resolution,
      seed,
      negativePrompt,
      visibleWatermark,
    })),
  );

  if (referenceImages && referenceImages.length > 0) {
    await createGenImageReferences(
      records.flatMap((record) =>
        referenceImages.map((reference, sortOrder) => ({
          genImageId: record.id,
          mediaId: reference.mediaId,
          origin: reference.origin,
          sortOrder,
        })),
      ),
    );
  }

  return getGenImageRowsByIds({ ids: records.map((record) => record.id) });
}

async function enqueueGenImagesJob(
  records: GenImageWithMedia[],
  referenceImageDtos: GenImageReferenceDto[],
): Promise<GenImageDto[]> {
  const genImageIds = records.map((record) => record.id);

  const { error } = await tryCatch(() =>
    queue.genImages().add(GEN_IMAGES_JOB, genImagesJobSchema.parse({ genImageIds })),
  );

  if (error === null) {
    return records.map((record) => toGenImageDto(record, record.media, referenceImageDtos));
  }

  logger.error('Failed to enqueue gen-images job', { error, genImageIds });

  const failed = await updateGenImageStatusByIds({
    ids: genImageIds,
    status: 'failed',
    error: 'Failed to enqueue image generation',
  });

  return failed.map((record) => toGenImageDto(record, null, referenceImageDtos));
}

export async function requestGenImages(params: CreateImageParams): Promise<GenImageDto[]> {
  const records = await createGenImageBatch(params);
  const referenceImageDtos = buildReferenceImageDtos(params.referenceImages);

  return enqueueGenImagesJob(records, referenceImageDtos);
}

type GeneratedMediaType = 'image/png' | 'image/jpeg' | 'image/webp';

const fileExtensionByMediaType: Record<GeneratedMediaType, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
};

function isGeneratedMediaType(mediaType: string): mediaType is GeneratedMediaType {
  return mediaType in fileExtensionByMediaType;
}

interface GeneratedImageUpload {
  storageKey: string;
  mimeType: GeneratedMediaType;
  size: number;
}

export interface StoredGenImage {
  storageKey: string;
  mimeType: string;
  size: number;
  visibleWatermark: boolean;
}

/** The provider call is all-or-nothing. Results are in the order of `rows`. */
async function generateAndUploadBatch(rows: GenImageWithMedia[]): Promise<GeneratedImageUpload[]> {
  const [first] = rows;

  if (!first) {
    throw new Error('Gen images batch is empty');
  }

  const { userId, prompt, provider, model, seed, negativePrompt, visibleWatermark } = first;
  // Storage keys are prefixed by the author, who may have been deleted mid-generation.
  if (!userId) {
    throw new Error(`Gen image ${first.id} has no author left to store its output under`);
  }
  const resolution: ImageResolution = first.resolution ?? '1K';
  const aspectRatio: AspectRatio = first.aspectRatio ?? '1:1';

  const providerParams = getImageCallOptions(provider, {
    model,
    resolution,
    aspectRatio,
    seed,
    negativePrompt,
  });

  // The object form is only used with references, so the plain path stays unchanged.
  let generateImagePrompt: GenerateImageParams['prompt'] = prompt;

  if (first.references.length > 0) {
    const { error: referenceDownloadError, data: referenceBuffers } = await tryCatch(() =>
      Promise.all(
        first.references.map(async (reference) => {
          const { buffer } = await downloadObjectBuffer(
            reference.media.bucket,
            reference.media.storageKey,
          );
          return buffer;
        }),
      ),
    );

    if (referenceDownloadError !== null || !referenceBuffers) {
      logger.error('Failed to download reference images', { referenceDownloadError });
      throw new Error('Failed to download reference images');
    }

    generateImagePrompt = { text: prompt, images: referenceBuffers };
  }

  const { error: imageGenError, data: imageGenResult } = await tryCatch(() =>
    generateImage({
      model: getImageModel({ provider, model }),
      prompt: generateImagePrompt,
      n: rows.length,
      seed: providerParams.seed,
      aspectRatio: providerParams.aspectRatio,
      size: providerParams.size,
      maxImagesPerCall: providerParams.maxImagesPerCall,
      providerOptions: providerParams.providerOptions,
    }),
  );

  if (imageGenError !== null || !imageGenResult) {
    logger.error('Image generation failed', { imageGenError });
    throw new Error('Image generation failed');
  }

  // Providers can silently ignore settings such as `seed`, so log their warnings.
  if (imageGenResult.warnings.length > 0) {
    logger.warn('Image generation returned warnings', {
      provider,
      model,
      warnings: imageGenResult.warnings,
    });
  }

  const { images: genImages } = imageGenResult;

  const { bucketName, prefix } = getImgGenBucketNameForUser(userId);
  // Labeled outputs go under an internal key until the watermark job moves them.
  const keyPrefix = visibleWatermark ? toUnlabeledPrefix(prefix) : prefix;

  return Promise.all(
    genImages.map(async (image) => {
      const buffer = Buffer.from(image.uint8Array);
      const { mediaType } = image;

      if (!isGeneratedMediaType(mediaType)) {
        throw new Error(`Unsupported generated image type: ${mediaType}`);
      }

      const { key } = await uploadObjectBuffer({
        bucketName,
        key: `${keyPrefix}/${randomUUID()}.${fileExtensionByMediaType[mediaType]}`,
        buffer,
        contentType: mediaType,
      });

      return { storageKey: key, mimeType: mediaType, size: buffer.byteLength };
    }),
  );
}

export interface CompleteGenImagesParams {
  rows: GenImageWithMedia[];
  images: StoredGenImage[];
}

/** `visibleWatermark` is the actual outcome, not the request. */
export async function completeGenImages({
  rows,
  images,
}: CompleteGenImagesParams): Promise<GenImageWithMedia[]> {
  const mediaRows = await Promise.all(
    images.map((image, index) =>
      createMedia({
        ownerWorkspaceId: rows[index].workspaceId,
        bucket: config.s3ImagesBucketName,
        storageKey: image.storageKey,
        filename: image.storageKey.split('/').pop() ?? image.storageKey,
        mimeType: image.mimeType,
        size: image.size,
        origin: 'generated',
      }),
    ),
  );

  const updated = await Promise.all(
    rows.map((row, index) =>
      updateGenImageStatus({
        id: row.id,
        status: 'completed',
        mediaId: mediaRows[index].id,
        visibleWatermark: images[index].visibleWatermark,
      }),
    ),
  );

  return updated.map((record, index) => ({
    ...record,
    media: mediaRows[index],
    references: rows[index].references,
  }));
}

export interface GenImagesCompleted {
  outcome: 'completed';
  images: GenImageWithMedia[];
}

export interface GenImagesWatermarking {
  outcome: 'watermarking';
}

export type RunGenImagesResult = GenImagesCompleted | GenImagesWatermarking;

async function enqueueVisibleWatermarkForImages(
  genImageIds: string[],
  uploads: GeneratedImageUpload[],
): Promise<void> {
  const data = visibleWatermarkJobSchema.parse({
    kind: 'image',
    genImageIds,
    outputs: uploads.map((upload, index) => ({
      genImageId: genImageIds[index],
      storageKey: upload.storageKey,
      mimeType: upload.mimeType,
      size: upload.size,
    })),
  });

  await queue.visibleWatermark().add(APPLY_VISIBLE_WATERMARK_JOB, data, { attempts: 3 });
}

/** With a label, rows stay processing until the watermark job completes them. Notifications are the processors' job. */
export async function runGenImages({
  genImageIds,
}: {
  genImageIds: string[];
}): Promise<RunGenImagesResult> {
  const rows = await getGenImageRowsByIds({ ids: genImageIds });

  if (rows.length === 0) {
    throw new Error(`No gen images found for ids: ${genImageIds.join(', ')}`);
  }

  await updateGenImageStatusByIds({ ids: genImageIds, status: 'processing' });

  const { error, data: uploads } = await tryCatch(() => generateAndUploadBatch(rows));

  if (error !== null || !uploads) {
    logger.error('Image generation failed', { error, genImageIds });
    await updateGenImageStatusByIds({
      ids: genImageIds,
      status: 'failed',
      error: error?.message ?? 'Image generation failed',
    });
    throw error ?? new Error('Image generation failed');
  }

  if (rows[0].visibleWatermark) {
    const { error: enqueueError } = await tryCatch(() =>
      enqueueVisibleWatermarkForImages(genImageIds, uploads),
    );

    if (enqueueError === null) {
      return { outcome: 'watermarking' };
    }

    logger.error('Failed to enqueue visible-watermark job, storing raw images', {
      error: enqueueError,
      genImageIds,
    });
  }

  const images = await completeGenImages({
    rows,
    images: uploads.map((upload) => ({
      storageKey: upload.storageKey,
      mimeType: upload.mimeType,
      size: upload.size,
      visibleWatermark: false,
    })),
  });

  return { outcome: 'completed', images };
}

type CreateImagesWithDefaultModelParams = {
  userId: string;
  prompt: string;
  aspectRatio?: AspectRatio;
  n?: number;
  seed?: number;
  negativePrompt?: string;
  workspaceId: string;
};

interface ResolvedDefaultImageModel {
  provider: GenerateImagesInput['provider'];
  model: string;
  capabilities: AiModel['capabilities'];
}

async function resolveDefaultImageModel(): Promise<ResolvedDefaultImageModel> {
  const { error, data: imageModel } = await tryCatch(() =>
    getDefaultAiModelByModality({ modality: 'image' }),
  );

  if (error !== null || !imageModel || !isImageGenProvider(imageModel.provider)) {
    logger.error('No image generation model available', { error });
    throw new Error('No image generation model available');
  }

  return {
    provider: imageModel.provider,
    model: imageModel.model,
    capabilities: imageModel.capabilities,
  };
}

/** Runs inline for callers already in the worker. Unsupported seed and negativePrompt are dropped (fail closed). */
export async function createGenImagesWithDefaultModel(
  params: CreateImagesWithDefaultModelParams,
): Promise<GenImageWithMedia[]> {
  const { provider, model, capabilities } = await resolveDefaultImageModel();

  const rows = await createGenImageBatch({
    ...params,
    seed: capabilities?.supportsSeed ? params.seed : undefined,
    negativePrompt: capabilities?.supportsNegativePrompt ? params.negativePrompt : undefined,
    provider,
    model,
  });

  const result = await runGenImages({ genImageIds: rows.map((row) => row.id) });

  if (result.outcome !== 'completed') {
    throw new Error('Inline image generation cannot wait for the visible watermark');
  }

  return result.images;
}

/** Queued variant for callers in the API process. */
export async function requestGenImagesWithDefaultModel(
  params: CreateImagesWithDefaultModelParams,
): Promise<GenImageDto[]> {
  const { provider, model, capabilities } = await resolveDefaultImageModel();

  return requestGenImages({
    ...params,
    seed: capabilities?.supportsSeed ? params.seed : undefined,
    negativePrompt: capabilities?.supportsNegativePrompt ? params.negativePrompt : undefined,
    provider,
    model,
  });
}

function isImageGenProvider(provider: string): provider is GenerateImagesInput['provider'] {
  return (imageGenProviders as readonly string[]).includes(provider);
}
