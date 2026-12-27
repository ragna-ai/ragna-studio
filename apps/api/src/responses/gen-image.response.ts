import type { GenImageDto as RequestedGenImage } from '@repo/ai';
import type { GenImage, GenImageReferenceWithMedia, GenImageWithMedia } from '@repo/database';
import type { GenImageReferenceOrigin } from '@repo/database/schema';
import { toPublicMediaUrl } from '@repo/storage';
import type { ListGenImagesResult } from '../services/imagegen.service';

interface GenImageReferenceDto {
  origin: GenImageReferenceOrigin;
  imgUrl: string;
}

interface GenImageDto {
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
}

function toGenImageReferenceDto(reference: GenImageReferenceWithMedia): GenImageReferenceDto {
  return { origin: reference.origin, imgUrl: toPublicMediaUrl(reference.media.storageKey) };
}

function toGenImageDto(record: GenImageWithMedia): GenImageDto {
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
    referenceImages: record.references.map(toGenImageReferenceDto),
    // There is no media until the worker has finished.
    imgUrl: record.media ? toPublicMediaUrl(record.media.storageKey) : undefined,
  };
}

// Fields are named so that a change to @repo/ai's DTO can't silently change the API.
function toRequestedGenImageDto(genImage: RequestedGenImage): GenImageDto {
  return {
    id: genImage.id,
    status: genImage.status,
    error: genImage.error,
    prompt: genImage.prompt,
    createdAt: genImage.createdAt,
    aspectRatio: genImage.aspectRatio,
    resolution: genImage.resolution,
    seed: genImage.seed,
    negativePrompt: genImage.negativePrompt,
    visibleWatermark: genImage.visibleWatermark,
    provider: genImage.provider,
    model: genImage.model,
    referenceImages: genImage.referenceImages.map((reference) => ({
      origin: reference.origin,
      imgUrl: reference.imgUrl,
    })),
    imgUrl: genImage.imgUrl,
  };
}

export interface GenImageListResponse {
  genImages: GenImageDto[];
  meta: ListGenImagesResult['meta'];
}

export interface RequestedGenImageListResponse {
  genImages: GenImageDto[];
}

export function toGenImageListResponse({
  genImages,
  meta,
}: ListGenImagesResult): GenImageListResponse {
  return { genImages: genImages.map(toGenImageDto), meta: { totalCount: meta.totalCount } };
}

export function toRequestedGenImageListResponse(
  genImages: RequestedGenImage[],
): RequestedGenImageListResponse {
  return { genImages: genImages.map(toRequestedGenImageDto) };
}
