import type { GenVideo, GenVideoWithMedia } from '@repo/database';
import { toPublicMediaUrl } from '@repo/storage';
import type { ListGenVideosResult } from '../services/videogen.service';

interface GenVideoDto {
  id: string;
  prompt: string;
  status: GenVideo['status'];
  error: string | null;
  aspectRatio: GenVideo['aspectRatio'];
  resolution: GenVideo['resolution'];
  duration: number | null;
  generateAudio: boolean;
  model: string;
  isDraft: boolean;
  parentGenVideoId: string | null;
  visibleWatermark: boolean;
  createdAt: Date;
  videoUrl?: string;
}

function toGenVideoDto(record: GenVideoWithMedia): GenVideoDto {
  return {
    id: record.id,
    prompt: record.prompt,
    status: record.status,
    error: record.error,
    aspectRatio: record.aspectRatio,
    resolution: record.resolution,
    duration: record.duration,
    generateAudio: record.generateAudio,
    model: record.model,
    isDraft: record.isDraft,
    parentGenVideoId: record.parentGenVideoId,
    visibleWatermark: record.visibleWatermark,
    createdAt: record.createdAt,
    videoUrl:
      record.status === 'completed' && record.media
        ? toPublicMediaUrl(record.media.storageKey)
        : undefined,
  };
}

export interface GenVideoResponse {
  genVideo: GenVideoDto;
}

export interface GenVideoListResponse {
  genVideos: GenVideoDto[];
  meta: ListGenVideosResult['meta'];
}

export function toGenVideoResponse(record: GenVideoWithMedia): GenVideoResponse {
  return { genVideo: toGenVideoDto(record) };
}

export function toGenVideoListResponse({
  genVideos,
  meta,
}: ListGenVideosResult): GenVideoListResponse {
  return { genVideos: genVideos.map(toGenVideoDto), meta: { totalCount: meta.totalCount } };
}
