import type { Folder, FolderWithDocumentCount } from '@repo/database';
import {
  createFolder,
  deleteFolderById,
  getFolderWithCountById,
  getFoldersWithCountByWorkspaceId,
  renameFolder,
} from '@repo/database';
import { logger } from '@repo/logger';
import { tryCatch } from '@repo/utils';
import { InternalServerErrorException, NotFoundException } from '../exceptions';

export async function listFolders({
  workspaceId,
}: {
  workspaceId: string;
}): Promise<FolderWithDocumentCount[]> {
  const { error, data: folders } = await tryCatch(() =>
    getFoldersWithCountByWorkspaceId({ workspaceId }),
  );

  if (error !== null || !folders) {
    logger.error('Failed to list folders', error);
    throw new InternalServerErrorException('Failed to list folders');
  }

  return folders;
}

export async function getFolder({
  workspaceId,
  folderId,
}: {
  workspaceId: string;
  folderId: string;
}): Promise<FolderWithDocumentCount> {
  const { error, data: folderRecord } = await tryCatch(() =>
    getFolderWithCountById({ folderId, workspaceId }),
  );

  if (error !== null) {
    logger.error('Failed to load folder', error);
    throw new InternalServerErrorException('Failed to load folder');
  }

  if (!folderRecord) {
    throw new NotFoundException('Folder not found');
  }

  return folderRecord;
}

export async function createFolderForUser({
  workspaceId,
  name,
}: {
  workspaceId: string;
  name: string;
}): Promise<Folder> {
  const { error, data: createdFolder } = await tryCatch(() => createFolder({ workspaceId, name }));

  if (error !== null || !createdFolder) {
    logger.error('Failed to create folder', error);
    throw new InternalServerErrorException('Failed to create folder');
  }

  return createdFolder;
}

export async function renameFolderForUser({
  workspaceId,
  folderId,
  name,
}: {
  workspaceId: string;
  folderId: string;
  name: string;
}): Promise<Folder> {
  const { error, data: updatedFolder } = await tryCatch(() =>
    renameFolder({ folderId, workspaceId, name }),
  );

  if (error !== null) {
    logger.error('Failed to rename folder', error);
    throw new InternalServerErrorException('Failed to rename folder');
  }

  if (!updatedFolder) {
    throw new NotFoundException('Folder not found');
  }

  return updatedFolder;
}

/** Documents move to root (FK set null). */
export async function deleteFolder({
  workspaceId,
  folderId,
}: {
  workspaceId: string;
  folderId: string;
}): Promise<void> {
  const wasDeleted = await deleteFolderById({ folderId, workspaceId });

  if (!wasDeleted) {
    throw new NotFoundException('Folder not found');
  }
}
