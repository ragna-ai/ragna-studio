import type { Folder, FolderWithDocumentCount } from '@repo/database';

interface FolderDto {
  id: string;
  workspaceId: string;
  name: string;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
}

interface FolderWithDocumentCountDto extends FolderDto {
  documentCount: number;
}

function toFolderDto(folder: Folder): FolderDto {
  return {
    id: folder.id,
    workspaceId: folder.workspaceId,
    name: folder.name,
    createdAt: folder.createdAt,
    updatedAt: folder.updatedAt,
    deletedAt: folder.deletedAt,
  };
}

function toFolderWithDocumentCountDto(folder: FolderWithDocumentCount): FolderWithDocumentCountDto {
  return { ...toFolderDto(folder), documentCount: folder.documentCount };
}

export interface FolderResponse {
  folder: FolderDto;
}

export interface FolderDetailResponse {
  folder: FolderWithDocumentCountDto;
}

export interface FolderListResponse {
  folders: FolderWithDocumentCountDto[];
}

export function toFolderResponse(folder: Folder): FolderResponse {
  return { folder: toFolderDto(folder) };
}

export function toFolderDetailResponse(folder: FolderWithDocumentCount): FolderDetailResponse {
  return { folder: toFolderWithDocumentCountDto(folder) };
}

export function toFolderListResponse(folders: FolderWithDocumentCount[]): FolderListResponse {
  return { folders: folders.map(toFolderWithDocumentCountDto) };
}
