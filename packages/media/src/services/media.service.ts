// Throws plain errors, never HTTP exceptions.

import {
  createMedia,
  deleteMediaByIds,
  findUnreferencedMediaByIds,
  findUnreferencedMediaOlderThan,
  getMediaByWorkspaceId,
  type Media,
  type MediaOrigin,
  type MediaTextExtractionStatus,
  type UnreferencedMedia,
} from '@repo/database';
import { logger } from '@repo/logger';
import { deleteObjects, getObjectStat, uploadObjectBuffer } from '@repo/storage';
import { createPrimaryId, tryCatch } from '@repo/utils';
import { resolveMediaStoragePlacement } from '../lib/media-keys';
import { MIME_TYPE_BY_MEDIA_KIND, type MediaKind } from '../types';

/** A DB check allows one owner. userId is unused today. */
export interface MediaOwner {
  userId?: string;
  workspaceId?: string;
}

function ownerId({ userId, workspaceId }: MediaOwner): string {
  const id = workspaceId ?? userId;

  if (!id) {
    throw new Error('A media owner requires exactly one of userId or workspaceId');
  }

  return id;
}

export interface StoreMediaInput {
  owner: MediaOwner;
  buffer: Buffer;
  filename: string;
  kind: MediaKind;
  origin: MediaOrigin;
  /** Capped by the caller. */
  extractedText?: string | null;
  /** When the caller enqueues worker extraction. */
  textExtractionStatus?: MediaTextExtractionStatus | null;
}

/** Extraction is the caller's job. */
export async function storeMedia({
  owner,
  buffer,
  filename,
  kind,
  origin,
  extractedText,
  textExtractionStatus,
}: StoreMediaInput): Promise<Media> {
  const mediaId = createPrimaryId();
  const id = ownerId(owner);
  const { bucket, storageKey } = resolveMediaStoragePlacement({ ownerId: id, mediaId, kind });
  const mimeType = MIME_TYPE_BY_MEDIA_KIND[kind];

  await uploadObjectBuffer({ bucketName: bucket, key: storageKey, buffer, contentType: mimeType });

  try {
    return await createMedia({
      id: mediaId,
      ownerUserId: owner.userId ?? null,
      ownerWorkspaceId: owner.workspaceId ?? null,
      bucket,
      storageKey,
      filename,
      mimeType,
      size: buffer.byteLength,
      origin,
      extractedText: extractedText ?? null,
      textExtractionStatus: textExtractionStatus ?? null,
    });
  } catch (createError) {
    await deleteMediaObjects([{ bucket, storageKey }]);
    throw createError;
  }
}

export interface CreateMediaForObjectInput {
  owner: MediaOwner;
  bucket: string;
  storageKey: string;
  mimeType: string;
  origin: MediaOrigin;
  filename?: string;
}

/** For an already uploaded object, so the size comes from a HEAD request. */
export async function createMediaForObject({
  owner,
  bucket,
  storageKey,
  mimeType,
  origin,
  filename,
}: CreateMediaForObjectInput): Promise<Media> {
  const { size } = await getObjectStat(bucket, storageKey);

  return createMedia({
    ownerUserId: owner.userId ?? null,
    ownerWorkspaceId: owner.workspaceId ?? null,
    bucket,
    storageKey,
    filename: filename ?? storageKey.split('/').pop() ?? storageKey,
    mimeType,
    size,
    origin,
  });
}

function objectId(bucket: string, storageKey: string): string {
  return `${bucket}/${storageKey}`;
}

/** Returns the `bucket/key` pairs not confirmed deleted. Never throws. */
async function deleteMediaObjectsReportingFailures(
  objects: { bucket: string; storageKey: string }[],
): Promise<Set<string>> {
  const failedKeys = new Set<string>();
  const storageKeysByBucket: Record<string, string[]> = {};
  for (const { bucket, storageKey } of objects) {
    (storageKeysByBucket[bucket] ??= []).push(storageKey);
  }

  for (const bucket of Object.keys(storageKeysByBucket)) {
    const storageKeys = storageKeysByBucket[bucket];
    const { error, data } = await tryCatch(() => deleteObjects(bucket, storageKeys));

    if (error !== null || !data) {
      logger.error('Failed to delete media objects from R2', { error, bucket, storageKeys });
      storageKeys.forEach((key) => failedKeys.add(objectId(bucket, key)));
      continue;
    }

    if (data.errors.length > 0) {
      logger.error('Failed to delete some media objects from R2', { bucket, keys: data.errors });
      data.errors.forEach((key) => failedKeys.add(objectId(bucket, key)));
    }
  }

  return failedKeys;
}

/** True only when every object was confirmed deleted. Never throws. */
async function deleteMediaObjects(
  objects: { bucket: string; storageKey: string }[],
): Promise<boolean> {
  const failedKeys = await deleteMediaObjectsReportingFailures(objects);
  return failedKeys.size === 0;
}

export interface MediaObjectRef {
  bucket: string;
  key: string;
}

/** Throws unless all are deleted, so the job retries. */
export async function deleteMediaObjectsByKeys({
  objects,
}: {
  objects: MediaObjectRef[];
}): Promise<void> {
  const mediaObjects = objects.map(({ bucket, key }) => ({ bucket, storageKey: key }));
  const allDeleted = await deleteMediaObjects(mediaObjects);
  if (!allDeleted) {
    throw new Error('Could not delete all media objects');
  }
}

/** No refcount check: the owning rows go with the workspace. */
export async function deleteWorkspaceMediaObjects({
  workspaceId,
}: {
  workspaceId: string;
}): Promise<boolean> {
  const { error, data: mediaRows } = await tryCatch(() => getMediaByWorkspaceId({ workspaceId }));

  if (error !== null || !mediaRows) {
    logger.error(`Failed to load media for workspace ${workspaceId}`, error);
    return false;
  }

  return deleteMediaObjects(mediaRows);
}

/** Best effort, never throws. A row whose object wasn't deleted stays for the sweep. */
export async function deleteMediaIfUnreferenced({
  mediaIds,
}: {
  mediaIds: string[];
}): Promise<void> {
  if (mediaIds.length === 0) {
    return;
  }

  const { error, data: unreferenced } = await tryCatch(() =>
    findUnreferencedMediaByIds({ ids: mediaIds }),
  );

  if (error !== null || !unreferenced) {
    logger.error('Failed to find unreferenced media for deletion', { error, mediaIds });
    return;
  }

  await deleteUnreferencedMedia(unreferenced);
}

async function deleteUnreferencedMedia(rows: UnreferencedMedia[]): Promise<void> {
  if (rows.length === 0) {
    return;
  }

  const failedKeys = await deleteMediaObjectsReportingFailures(rows);
  const deletableIds = rows
    .filter((row) => !failedKeys.has(objectId(row.bucket, row.storageKey)))
    .map((row) => row.id);

  const { error } = await tryCatch(() => deleteMediaByIds({ ids: deletableIds }));
  if (error !== null) {
    logger.error('Failed to delete media rows', { error, ids: deletableIds });
  }
}

export interface SweepUnreferencedMediaResult {
  /** Candidates, not deletions. */
  candidateCount: number;
}

/** S3 DeleteObjects accepts at most 1000 keys. */
export const SWEEP_CANDIDATE_LIMIT = 1000;

/** Covers races and failed best-effort deletes. */
export async function sweepUnreferencedMedia({
  olderThanHours,
  limit = SWEEP_CANDIDATE_LIMIT,
}: {
  olderThanHours: number;
  limit?: number;
}): Promise<SweepUnreferencedMediaResult> {
  const staleMedia = await findUnreferencedMediaOlderThan({ hours: olderThanHours, limit });

  await deleteMediaIfUnreferenced({ mediaIds: staleMedia.map((row) => row.id) });

  return { candidateCount: staleMedia.length };
}
