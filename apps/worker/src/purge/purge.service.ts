// R2 objects go before their rows, so a failed cleanup is retried.
import {
  deleteOrganizationById,
  deleteUsersByIds,
  getAllWorkspacesByOrganizationId,
  getOrganizationMemberUsers,
  getPersonalWorkspaceIdByUserId,
  listOrganizationIdsDeletedBefore,
  listUserIdsDeletedBefore,
} from '@repo/database';
import { removeOrganizationConnections } from '@repo/integrations';
import { logger } from '@repo/logger';
import { deleteWorkspaceMediaObjects } from '@repo/media';

const RECOVERY_WINDOW_DAYS = 30;
/** Per kind and run. */
export const PURGE_BATCH_SIZE = 50;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface PurgeExpiredDeletionsSummary {
  organizationsPurged: number;
  usersPurged: number;
  failures: number;
}

/** Revoke first, so a failing R2 cleanup never keeps a grant alive. Throws before deleting other rows. */
export async function purgeOrganization({
  organizationId,
}: {
  organizationId: string;
}): Promise<void> {
  const workspaces = await getAllWorkspacesByOrganizationId({ organizationId });
  const organizationMemberUsers = await getOrganizationMemberUsers({ organizationId });

  await removeOrganizationConnections({ organizationId });

  for (const { id: workspaceId } of workspaces) {
    const objectsDeleted = await deleteWorkspaceMediaObjects({ workspaceId });
    if (!objectsDeleted) {
      throw new Error(`Could not delete all media objects of workspace ${workspaceId}`);
    }
  }

  await deleteUsersByIds({ userIds: organizationMemberUsers.otherUserIds });
  await deleteOrganizationById({ organizationId });
  await deleteUsersByIds({ userIds: organizationMemberUsers.ownerUserIds });
}

/** R2 first, since the workspace rows cascade with the user. */
async function purgeUser({ userId }: { userId: string }): Promise<void> {
  const personalWorkspaceId = await getPersonalWorkspaceIdByUserId({ userId });
  if (personalWorkspaceId) {
    const objectsDeleted = await deleteWorkspaceMediaObjects({ workspaceId: personalWorkspaceId });
    if (!objectsDeleted) {
      throw new Error(`Could not delete all media objects of workspace ${personalWorkspaceId}`);
    }
  }

  await deleteUsersByIds({ userIds: [userId] });
}

/** One failure doesn't stop the rest. */
export async function purgeExpiredDeletions({
  now = new Date(),
  batchSize = PURGE_BATCH_SIZE,
}: { now?: Date; batchSize?: number } = {}): Promise<PurgeExpiredDeletionsSummary> {
  const cutoff = new Date(now.getTime() - RECOVERY_WINDOW_DAYS * DAY_MS);
  const summary: PurgeExpiredDeletionsSummary = {
    organizationsPurged: 0,
    usersPurged: 0,
    failures: 0,
  };

  for (const organizationId of await listOrganizationIdsDeletedBefore({
    date: cutoff,
    limit: batchSize,
  })) {
    try {
      await purgeOrganization({ organizationId });
      summary.organizationsPurged += 1;
    } catch (error) {
      logger.error(`Failed to purge organization ${organizationId}`, error);
      summary.failures += 1;
    }
  }

  for (const userId of await listUserIdsDeletedBefore({ date: cutoff, limit: batchSize })) {
    try {
      await purgeUser({ userId });
      summary.usersPurged += 1;
    } catch (error) {
      logger.error(`Failed to purge user ${userId}`, error);
      summary.failures += 1;
    }
  }

  return summary;
}
