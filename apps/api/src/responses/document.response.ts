import type { DocumentListRow, DocumentWithRelations } from '@repo/database';

interface DocumentListItemDto {
  id: string;
  workspaceId: string;
  folderId: string | null;
  folderName: string | null;
  title: string;
  createdByUserId: string | null;
  createdByUserName: string | null;
  createdByAgentId: string | null;
  createdByAgentName: string | null;
  createdAt: Date;
  updatedAt: Date;
}

interface DocumentDto extends DocumentListItemDto {
  content: string;
  contentVersion: number;
}

export interface DocumentResponse {
  document: DocumentDto;
}

export interface DocumentListResponse {
  documents: DocumentListItemDto[];
}

function toDocumentListItemDto(document: DocumentListRow): DocumentListItemDto {
  return {
    id: document.id,
    workspaceId: document.workspaceId,
    folderId: document.folderId,
    folderName: document.folder?.name ?? null,
    title: document.title,
    createdByUserId: document.createdByUserId,
    // Names come from the joined relations, only the author's kind is non-null.
    createdByUserName: document.createdByUser?.name ?? null,
    createdByAgentId: document.createdByAgentId,
    createdByAgentName: document.createdByAgent?.name ?? null,
    createdAt: document.createdAt,
    updatedAt: document.updatedAt,
  };
}

function toDocumentDto(document: DocumentWithRelations): DocumentDto {
  return {
    ...toDocumentListItemDto(document),
    content: document.content,
    contentVersion: document.contentVersion,
  };
}

export function toDocumentResponse(document: DocumentWithRelations): DocumentResponse {
  return { document: toDocumentDto(document) };
}

export function toDocumentListResponse(documents: DocumentListRow[]): DocumentListResponse {
  return { documents: documents.map(toDocumentListItemDto) };
}
