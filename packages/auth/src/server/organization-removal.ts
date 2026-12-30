import {
  getMediaByWorkspaceId,
  getOwnedOrganization,
  getPersonalWorkspaceIdByUserId,
  markOrganizationDeleted,
} from '@repo/database';
import { removeUserConnections } from '@repo/integrations';
import { logger } from '@repo/logger';
import {
  DELETE_MEDIA_OBJECTS_BATCH_SIZE,
  DELETE_MEDIA_OBJECTS_JOB,
  deleteMediaObjectsJobSchema,
  PURGE_ORGANIZATION_JOB,
  purgeOrganizationJobSchema,
  queue,
} from '@repo/queue';
import { APIError } from 'better-auth/api';

interface MediaObjectRef {
  bucket: string;
  key: string;
}

async function listPersonalWorkspaceObjects({
  userId,
}: {
  userId: string;
}): Promise<MediaObjectRef[]> {
  const workspaceId = await getPersonalWorkspaceIdByUserId({ userId });
  if (!workspaceId) return [];

  const mediaRows = await getMediaByWorkspaceId({ workspaceId });
  return mediaRows.map((row) => ({ bucket: row.bucket, key: row.storageKey }));
}

/** The cap only bounds the job payload; s3mini already batches by 1000. */
function chunkObjects(objects: MediaObjectRef[]): MediaObjectRef[][] {
  const chunks: MediaObjectRef[][] = [];
  for (let start = 0; start < objects.length; start += DELETE_MEDIA_OBJECTS_BATCH_SIZE) {
    chunks.push(objects.slice(start, start + DELETE_MEDIA_OBJECTS_BATCH_SIZE));
  }
  return chunks;
}

/** Best-effort and before the rows cascade away, else the storage objects are orphaned. */
async function enqueuePersonalWorkspaceCleanup({ userId }: { userId: string }): Promise<void> {
  try {
    const objects = await listPersonalWorkspaceObjects({ userId });
    if (objects.length === 0) return;

    const jobs = chunkObjects(objects).map((chunk) => ({
      name: DELETE_MEDIA_OBJECTS_JOB,
      data: deleteMediaObjectsJobSchema.parse({ objects: chunk }),
      opts: { attempts: 3 },
    }));
    await queue.purge().addBulk(jobs);
  } catch (error) {
    logger.error(`Failed to enqueue the personal workspace cleanup of user ${userId}`, error);
  }
}

/** A sole owner's organization is purged by a job, since better-auth deletes only the user row. */
export async function prepareUserRemoval({ userId }: { userId: string }): Promise<void> {
  await removeUserConnections({ userId });

  const owned = await getOwnedOrganization({ userId });
  if (!owned) {
    await enqueuePersonalWorkspaceCleanup({ userId });
    return;
  }

  if (owned.hasOtherActiveMembers) {
    throw new APIError('BAD_REQUEST', {
      message: 'Transfer ownership or delete the organization first.',
    });
  }

  await markOrganizationDeleted({ organizationId: owned.organizationId });
  await queue
    .purge()
    .add(
      PURGE_ORGANIZATION_JOB,
      purgeOrganizationJobSchema.parse({ organizationId: owned.organizationId }),
      { attempts: 3 },
    );
}
