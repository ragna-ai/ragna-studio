import type { KnowledgeFile, KnowledgeFileStatus } from '@repo/database';
import type {
  KnowledgeFileList,
  KnowledgeFileListSummary,
} from '../services/knowledge-file.service';

interface KnowledgeFileDto {
  id: string;
  name: string;
  mimeType: string;
  fileSize: number;
  status: KnowledgeFileStatus;
  isTruncated: boolean;
  errorMessage: string | null;
  createdAt: Date;
  updatedAt: Date;
  charCount: number;
}

export interface KnowledgeFileResponse {
  document: KnowledgeFileDto;
}

export interface UploadedKnowledgeFilesResponse {
  documents: KnowledgeFileDto[];
}

export interface KnowledgeFileListResponse {
  documents: KnowledgeFileDto[];
  summary: KnowledgeFileListSummary;
}

function toKnowledgeFileDto(file: KnowledgeFile): KnowledgeFileDto {
  return {
    id: file.id,
    name: file.name,
    mimeType: file.mimeType,
    fileSize: file.fileSize,
    status: file.status,
    isTruncated: file.isTruncated,
    errorMessage: file.errorMessage,
    createdAt: file.createdAt,
    updatedAt: file.updatedAt,
    // Never `extractedText` (up to 500k chars) or `storageKey` (internal), only the text's length.
    charCount: file.extractedText?.length ?? 0,
  };
}

export function toKnowledgeFileResponse(file: KnowledgeFile): KnowledgeFileResponse {
  return { document: toKnowledgeFileDto(file) };
}

export function toUploadedKnowledgeFilesResponse(
  files: KnowledgeFile[],
): UploadedKnowledgeFilesResponse {
  return { documents: files.map(toKnowledgeFileDto) };
}

export function toKnowledgeFileListResponse({
  documents,
  summary,
}: KnowledgeFileList): KnowledgeFileListResponse {
  return {
    documents: documents.map(toKnowledgeFileDto),
    summary: {
      totalReadyChars: summary.totalReadyChars,
      injectionThreshold: summary.injectionThreshold,
      mode: summary.mode,
    },
  };
}
