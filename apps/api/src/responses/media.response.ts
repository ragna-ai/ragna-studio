import type { MediaListRow } from '@repo/database';
import type { UploadedImageInput } from '../services/media.service';

interface MediaListItemDto {
  id: string;
  filename: string;
  mimeType: string;
  size: number;
  createdAt: Date;
}

function toMediaListItemDto(media: MediaListRow): MediaListItemDto {
  return {
    id: media.id,
    filename: media.filename,
    mimeType: media.mimeType,
    size: media.size,
    createdAt: media.createdAt,
  };
}

export interface MediaListResponse {
  media: MediaListItemDto[];
}

export interface UploadedImageInputResponse {
  mediaId: string;
  imgUrl: string;
}

export function toMediaListResponse(media: MediaListRow[]): MediaListResponse {
  return { media: media.map(toMediaListItemDto) };
}

export function toUploadedImageInputResponse(
  upload: UploadedImageInput,
): UploadedImageInputResponse {
  return { mediaId: upload.mediaId, imgUrl: upload.imgUrl };
}
