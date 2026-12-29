import type { DocumentFolderFilter, DocumentListRow, DocumentWithRelations } from '@repo/database';
import {
  createDocument,
  deleteDocumentById,
  getDocumentById,
  getDocumentsByWorkspaceId,
  updateDocument,
} from '@repo/database';
import type { DocumentExport } from '@repo/export';
import { toDocumentDocx, toDocumentMarkdown, toDocumentPdf, toDocumentText } from '@repo/export';
import { logger } from '@repo/logger';
import { tryCatch } from '@repo/utils';
import {
  EditConflictException,
  InternalServerErrorException,
  NotFoundException,
} from '../exceptions';
import { ROOT_FOLDER_FILTER } from '../validation/document.schema';
import { getFolder } from './folder.service';
import { throwIfForeignReference } from '../utils/foreign-reference';

/**
 * Loads one document, throwing 404 if it isn't found.
 * Callers rely on the workspace guard having already verified `workspaceId`
 * belongs to the authenticated user.
 */
async function loadDocument({
  workspaceId,
  documentId,
}: {
  workspaceId: string;
  documentId: string;
}): Promise<DocumentWithRelations> {
  const { error, data: documentRecord } = await tryCatch(() =>
    getDocumentById({ documentId, workspaceId }),
  );

  if (error !== null) {
    logger.error('Failed to load document', error);
    throw new InternalServerErrorException('Failed to load document');
  }

  if (!documentRecord) {
    throw new NotFoundException('Document not found');
  }

  return documentRecord;
}

/**
 * Maps the `folderId` query value to the repository filter. A folder of another workspace answers 404.
 */
async function resolveFolderFilter({
  workspaceId,
  folderId,
}: {
  workspaceId: string;
  folderId?: string;
}): Promise<DocumentFolderFilter> {
  if (folderId === undefined) {
    return { kind: 'all' };
  }

  if (folderId === ROOT_FOLDER_FILTER) {
    return { kind: 'unfiled' };
  }

  const folderRecord = await getFolder({ workspaceId, folderId });
  return { kind: 'folder', folderId: folderRecord.id };
}

/**
 * [GET] /workspace/:workspaceId/document
 * Lists a workspace's documents, most recently updated first.
 */
export async function listDocuments({
  workspaceId,
  folderId,
}: {
  workspaceId: string;
  folderId?: string;
}): Promise<DocumentListRow[]> {
  const folderFilter = await resolveFolderFilter({ workspaceId, folderId });
  const { error, data: documents } = await tryCatch(() =>
    getDocumentsByWorkspaceId({ workspaceId, folderFilter }),
  );

  if (error !== null || !documents) {
    logger.error('Failed to list documents', error);
    throw new InternalServerErrorException('Failed to list documents');
  }

  return documents;
}

/**
 * [GET] /workspace/:workspaceId/document/:documentId
 */
export async function getDocument({
  workspaceId,
  documentId,
}: {
  workspaceId: string;
  documentId: string;
}): Promise<DocumentWithRelations> {
  return loadDocument({ workspaceId, documentId });
}

// EXPORT

export type DocumentExportFormat = 'md' | 'txt' | 'pdf' | 'docx';

export interface DocumentExportFile {
  bytes: Uint8Array;
  contentType: string;
  filename: string;
}

const DOCUMENT_EXPORT_WRITERS: Record<
  DocumentExportFormat,
  (input: DocumentExport) => Promise<{ bytes: Uint8Array; contentType: string }>
> = {
  md: toDocumentMarkdown,
  txt: toDocumentText,
  pdf: toDocumentPdf,
  docx: toDocumentDocx,
};

const DOCUMENT_EXPORT_FILE_EXTENSION: Record<DocumentExportFormat, string> = {
  md: 'md',
  txt: 'txt',
  pdf: 'pdf',
  docx: 'docx',
};

// Same slug rule as dataset export: lowercase, ASCII, hyphen-separated, no leading
// or trailing hyphens. Kept local to this service rather than shared with
// `dataset.service.ts`: datasets and documents deliberately share no access
// logic or mapping code (decision "A generic /export endpoint", rejected).
function slugifyDocumentTitle(title: string): string {
  const slug = title
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

  return slug.length > 0 ? slug : 'document';
}

function toDocumentExportFilename(title: string, format: DocumentExportFormat): string {
  const exportDate = new Date().toISOString().slice(0, 10);
  return `${slugifyDocumentTitle(title)}-${exportDate}.${DOCUMENT_EXPORT_FILE_EXTENSION[format]}`;
}

/**
 * [GET] /workspace/:workspaceId/document/:documentId/export
 * `content` is already canonical markdown (documents/prd.md), so the
 * mapping to `DocumentExport` is a straight pass-through; every writer
 * parses it once inside `@repo/export`. An empty document still exports a
 * title-only file.
 */
export async function exportDocument({
  workspaceId,
  documentId,
  format,
}: {
  workspaceId: string;
  documentId: string;
  format: DocumentExportFormat;
}): Promise<DocumentExportFile> {
  const documentRecord = await loadDocument({ workspaceId, documentId });

  const { bytes, contentType } = await DOCUMENT_EXPORT_WRITERS[format]({
    title: documentRecord.title,
    markdown: documentRecord.content,
  });

  return {
    bytes,
    contentType,
    filename: toDocumentExportFilename(documentRecord.title, format),
  };
}

/**
 * [POST] /workspace/:workspaceId/document
 * Human-created: sets createdByUserId, never createdByAgentId.
 */
export async function createDocumentForUser({
  workspaceId,
  userId,
  title,
  content,
  folderId,
}: {
  workspaceId: string;
  userId: string;
  title: string;
  content?: string;
  folderId?: string | null;
}): Promise<DocumentWithRelations> {
  const { error, data: createdDocument } = await tryCatch(() =>
    createDocument({ workspaceId, folderId, title, content, createdByUserId: userId }),
  );

  if (error !== null) {
    throwIfForeignReference(error);
  }

  if (error !== null || !createdDocument) {
    logger.error('Failed to create document', error);
    throw new InternalServerErrorException('Failed to create document');
  }

  return loadDocument({ workspaceId, documentId: createdDocument.id });
}

/**
 * [PATCH] /workspace/:workspaceId/document/:documentId
 * Also the autosave endpoint (debounced client-side). Content sent with the
 * version it is based on is rejected when the stored text changed meanwhile.
 */
export async function updateDocumentForUser({
  workspaceId,
  documentId,
  title,
  content,
  folderId,
  expectedContentVersion,
}: {
  workspaceId: string;
  documentId: string;
  title?: string;
  content?: string;
  folderId?: string | null;
  expectedContentVersion?: number;
}): Promise<DocumentWithRelations> {
  const { error, data: result } = await tryCatch(() =>
    updateDocument({
      documentId,
      workspaceId,
      title,
      content,
      folderId,
      expectedContentVersion,
    }),
  );

  if (error !== null) {
    throwIfForeignReference(error);
    logger.error('Failed to update document', error);
    throw new InternalServerErrorException('Failed to update document');
  }

  if (!result || result.status === 'not-found') {
    throw new NotFoundException('Document not found');
  }
  if (result.status === 'conflict') {
    throw new EditConflictException(result.conflict);
  }

  // A later save may land before this read. The text and its version must stay the written ones,
  // or the client's next save would replace a text it never saw.
  const reloaded = await loadDocument({ workspaceId, documentId });
  const { content: savedContent, contentVersion } = result.document;
  return { ...reloaded, content: savedContent, contentVersion };
}

/**
 * [DELETE] /workspace/:workspaceId/document/:documentId
 */
export async function deleteDocument({
  workspaceId,
  documentId,
}: {
  workspaceId: string;
  documentId: string;
}): Promise<void> {
  const wasDeleted = await deleteDocumentById({ documentId, workspaceId });

  if (!wasDeleted) {
    throw new NotFoundException('Document not found');
  }
}
