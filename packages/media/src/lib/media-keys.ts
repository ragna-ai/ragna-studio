// No chatId in keys: deletion is row-driven. `ownerId` is the row's owner FK.

import { config } from '@repo/config';
import { toPublicMediaUrl } from '@repo/storage';
import { IMAGE_KINDS, type MediaKind } from '../types';

/** Public bucket, so the CDN URL works. */
export function getChatUploadImageKey({
  ownerId,
  mediaId,
}: {
  ownerId: string;
  mediaId: string;
}): string {
  return `${ownerId}/images/chat-uploads/${mediaId}`;
}

export function toChatUploadImageUrl({
  ownerId,
  mediaId,
}: {
  ownerId: string;
  mediaId: string;
}): string {
  return toPublicMediaUrl(getChatUploadImageKey({ ownerId, mediaId }));
}

/** A new key per version, so the CDN never serves the original. */
export function getAgentImageKey({
  ownerId,
  mediaId,
}: {
  ownerId: string;
  mediaId: string;
}): string {
  return `${ownerId}/images/agent-images/${mediaId}.webp`;
}

/** Private bucket: served through authenticated routes only. */
export function getMediaDocumentKey({
  ownerId,
  mediaId,
}: {
  ownerId: string;
  mediaId: string;
}): string {
  return `${ownerId}/media/${mediaId}`;
}

export interface MediaStoragePlacement {
  bucket: string;
  storageKey: string;
}

export function resolveMediaStoragePlacement({
  ownerId,
  mediaId,
  kind,
}: {
  ownerId: string;
  mediaId: string;
  kind: MediaKind;
}): MediaStoragePlacement {
  if (IMAGE_KINDS.includes(kind)) {
    return {
      bucket: config.s3ImagesBucketName,
      storageKey: getChatUploadImageKey({ ownerId, mediaId }),
    };
  }

  return {
    bucket: config.s3DocumentsBucketName,
    storageKey: getMediaDocumentKey({ ownerId, mediaId }),
  };
}
