import { AGENT_CONTEXT_INJECTION_THRESHOLD } from '@repo/ai';
import { config } from '@repo/config';
import type { Agent, KnowledgeFile, KnowledgeFileListRow } from '@repo/database';
import {
  AgentLockedError,
  getAgentByIdAndWorkspaceId,
  getKnowledgeFileByIdAndAgentId,
  getKnowledgeFilesByAgentId,
  updateKnowledgeFileWhileUnlocked,
} from '@repo/database';
import {
  addKnowledgeFiles,
  deleteKnowledgeFile as deleteKnowledgeFileAndIndex,
  hasRoomForKnowledgeFiles,
  MAX_FILES_PER_KNOWLEDGE_BASE,
  reingestKnowledgeFile,
} from '@repo/knowledge';
import { logger } from '@repo/logger';
import {
  DOCUMENT_KINDS,
  MIME_TYPE_BY_MEDIA_KIND,
  sniffMediaKind,
  type MediaKind,
} from '@repo/media';
import { deleteObjects, uploadObjectBuffer } from '@repo/storage';
import { createPrimaryId, tryCatch } from '@repo/utils';
import { randomUUID } from 'node:crypto';
import {
  AgentLockedException,
  BadRequestException,
  InternalServerErrorException,
  NotFoundException,
} from '../exceptions';
import {
  MAX_FILES_PER_UPLOAD_REQUEST,
  MAX_UPLOAD_FILE_BYTES,
  MAX_UPLOAD_FILE_MB,
} from '../utils/upload-limits';

type KnowledgeFileValidation = { kind: MediaKind; mimeType: string } | { error: string };

/** Type is sniffed from content, never the client's `file.type`. */
function validateKnowledgeFileFile({
  filename,
  fileSize,
  buffer,
}: {
  filename: string;
  fileSize: number;
  buffer: Buffer;
}): KnowledgeFileValidation {
  if (fileSize === 0) {
    return { error: `"${filename}" is empty` };
  }

  if (fileSize > MAX_UPLOAD_FILE_BYTES) {
    return { error: `"${filename}" is larger than ${MAX_UPLOAD_FILE_MB} MB` };
  }

  const sniffed = sniffMediaKind(buffer, filename, { accept: DOCUMENT_KINDS });

  if (!sniffed) {
    return {
      error: `"${filename}" is not a supported file type (pdf, docx, pptx, xlsx, csv, txt, md)`,
    };
  }

  return { kind: sniffed.kind, mimeType: MIME_TYPE_BY_MEDIA_KIND[sniffed.kind] };
}

/** A replace gets a new uploadId, so the old object is never overwritten. */
async function uploadKnowledgeFileFile({
  agentId,
  documentId,
  buffer,
  contentType,
}: {
  agentId: string;
  documentId: string;
  buffer: Buffer;
  contentType: string;
}): Promise<string> {
  const key = `agents/${agentId}/${documentId}/${randomUUID()}`;

  await uploadObjectBuffer({
    bucketName: config.s3DocumentsBucketName,
    key,
    buffer,
    contentType,
  });

  return key;
}

/** Best effort, so a stray object never blocks the action. */
async function deleteKnowledgeFileObjects(storageKeys: string[]): Promise<void> {
  if (storageKeys.length === 0) {
    return;
  }

  const { error, data } = await tryCatch(() =>
    deleteObjects(config.s3DocumentsBucketName, storageKeys),
  );

  if (error !== null) {
    logger.error('Failed to delete agent document objects from R2', { error, storageKeys });
    return;
  }

  if (data && data.errors.length > 0) {
    logger.error('Failed to delete some agent document objects from R2', {
      keys: data.errors,
    });
  }
}

/** The cascade only cleans up the database side. */
export async function deleteKnowledgeFilesForAgent({
  agentId,
}: {
  agentId: string;
}): Promise<void> {
  const { data: documents } = await tryCatch(() => getKnowledgeFilesByAgentId({ agentId }));

  if (documents && documents.length > 0) {
    await deleteKnowledgeFileObjects(documents.map((document) => document.storageKey));
  }
}

/** The workspace guard already proved ownership of `workspaceId`. */
async function loadOwnedAgent({
  agentId,
  workspaceId,
}: {
  agentId: string;
  workspaceId: string;
}): Promise<Agent> {
  const { error, data: agent } = await tryCatch(() =>
    getAgentByIdAndWorkspaceId({ agentId, workspaceId }),
  );

  if (error !== null) {
    logger.error('Failed to load agent', error);
    throw new InternalServerErrorException('Failed to load agent');
  }

  if (!agent) {
    throw new NotFoundException('Agent not found');
  }

  return agent;
}

/** Knowledge files are part of a locked agent's configuration. */
function assertAgentUnlocked(agent: Agent): void {
  if (agent.lockedVersionId) {
    throw new AgentLockedException();
  }
}

/** A lock won the race: answer like the pre-check. */
function throwIfAgentLocked(error: unknown): void {
  if (error instanceof AgentLockedError) {
    throw new AgentLockedException();
  }
}

/** Resolve the agent first via `loadOwnedAgent`. */
async function loadOwnedDocument({
  agentId,
  documentId,
}: {
  agentId: string;
  documentId: string;
}): Promise<KnowledgeFile> {
  const { error, data: document } = await tryCatch(() =>
    getKnowledgeFileByIdAndAgentId({ id: documentId, agentId }),
  );

  if (error !== null) {
    logger.error('Failed to load agent document', error);
    throw new InternalServerErrorException('Failed to load document');
  }

  if (!document) {
    throw new NotFoundException('Document not found');
  }

  return document;
}

export interface KnowledgeFileListSummary {
  totalReadyChars: number;
  injectionThreshold: number;
  mode: 'inject' | 'retrieval';
}

export interface KnowledgeFileList {
  documents: KnowledgeFileListRow[];
  summary: KnowledgeFileListSummary;
}

/** Never returns extractedText. */
export async function listKnowledgeFiles({
  agentId,
  workspaceId,
}: {
  agentId: string;
  workspaceId: string;
}): Promise<KnowledgeFileList> {
  const agent = await loadOwnedAgent({ agentId, workspaceId });

  const { error, data: documents } = await tryCatch(() =>
    getKnowledgeFilesByAgentId({ agentId: agent.id }),
  );

  if (error !== null || !documents) {
    logger.error('Failed to list agent documents', error);
    throw new InternalServerErrorException('Failed to list documents');
  }

  const totalReadyChars = documents
    .filter((document) => document.status === 'ready')
    .reduce((sum, document) => sum + document.charCount, 0);

  return {
    documents,
    summary: {
      totalReadyChars,
      injectionThreshold: AGENT_CONTEXT_INJECTION_THRESHOLD,
      mode: totalReadyChars > AGENT_CONTEXT_INJECTION_THRESHOLD ? 'retrieval' : 'inject',
    },
  };
}

/** All-or-nothing: one invalid file rejects the batch. */
export async function uploadKnowledgeFiles({
  agentId,
  workspaceId,
  files,
}: {
  agentId: string;
  workspaceId: string;
  files: File[];
}): Promise<KnowledgeFile[]> {
  const agent = await loadOwnedAgent({ agentId, workspaceId });
  assertAgentUnlocked(agent);

  if (files.length === 0) {
    throw new BadRequestException('At least one file is required');
  }

  if (files.length > MAX_FILES_PER_UPLOAD_REQUEST) {
    throw new BadRequestException(`At most ${MAX_FILES_PER_UPLOAD_REQUEST} files per request`);
  }

  const { error: listError, data: existingDocuments } = await tryCatch(() =>
    getKnowledgeFilesByAgentId({ agentId: agent.id }),
  );

  if (listError !== null || !existingDocuments) {
    logger.error('Failed to load existing agent documents', listError);
    throw new InternalServerErrorException('Failed to load existing documents');
  }

  if (
    !hasRoomForKnowledgeFiles({
      existingFileCount: existingDocuments.length,
      newFileCount: files.length,
    })
  ) {
    throw new BadRequestException(
      `An agent can have at most ${MAX_FILES_PER_KNOWLEDGE_BASE} documents`,
    );
  }

  // Validate every file before storing any.
  const validatedFiles: { file: File; buffer: Buffer; mimeType: string }[] = [];
  for (const file of files) {
    const buffer = Buffer.from(await file.arrayBuffer());
    const validation = validateKnowledgeFileFile({
      filename: file.name,
      fileSize: file.size,
      buffer,
    });

    if ('error' in validation) {
      throw new BadRequestException(validation.error);
    }

    validatedFiles.push({ file, buffer, mimeType: validation.mimeType });
  }

  const { error: uploadError, data: uploads } = await tryCatch(() =>
    Promise.all(
      validatedFiles.map(async ({ file, buffer, mimeType }) => {
        const documentId = createPrimaryId();
        const storageKey = await uploadKnowledgeFileFile({
          agentId: agent.id,
          documentId,
          buffer,
          contentType: mimeType,
        });

        return { documentId, storageKey, name: file.name, mimeType, fileSize: file.size };
      }),
    ),
  );

  if (uploadError !== null || !uploads) {
    logger.error('Failed to upload agent documents to R2', uploadError);
    throw new InternalServerErrorException('Failed to upload documents');
  }

  const { error: createError, data: createdDocuments } = await tryCatch(() =>
    addKnowledgeFiles(
      uploads.map((upload) => ({
        id: upload.documentId,
        agentId: agent.id,
        name: upload.name,
        storageKey: upload.storageKey,
        mimeType: upload.mimeType,
        fileSize: upload.fileSize,
        status: 'pending' as const,
      })),
    ),
  );

  throwIfAgentLocked(createError);

  if (createError !== null || !createdDocuments) {
    logger.error('Failed to save agent documents', createError);
    throw new InternalServerErrorException('Failed to save documents');
  }

  return createdDocuments;
}

/** `name` is untouched. */
export async function replaceKnowledgeFileFile({
  agentId,
  workspaceId,
  documentId,
  file,
}: {
  agentId: string;
  workspaceId: string;
  documentId: string;
  file: File;
}): Promise<KnowledgeFile> {
  const agent = await loadOwnedAgent({ agentId, workspaceId });
  assertAgentUnlocked(agent);
  const document = await loadOwnedDocument({ agentId: agent.id, documentId });

  const buffer = Buffer.from(await file.arrayBuffer());
  const validation = validateKnowledgeFileFile({
    filename: file.name,
    fileSize: file.size,
    buffer,
  });

  if ('error' in validation) {
    throw new BadRequestException(validation.error);
  }

  const { error: uploadError, data: storageKey } = await tryCatch(() =>
    uploadKnowledgeFileFile({
      agentId: agent.id,
      documentId: document.id,
      buffer,
      contentType: validation.mimeType,
    }),
  );

  if (uploadError !== null || !storageKey) {
    logger.error('Failed to upload replacement agent document to R2', uploadError);
    throw new InternalServerErrorException('Failed to upload document');
  }

  const { error: updateError, data: updated } = await tryCatch(() =>
    reingestKnowledgeFile({
      id: document.id,
      agentId: agent.id,
      replacement: { storageKey, mimeType: validation.mimeType, fileSize: file.size },
    }),
  );

  throwIfAgentLocked(updateError);

  if (updateError !== null || !updated) {
    logger.error('Failed to save replaced agent document', updateError);
    throw new InternalServerErrorException('Failed to replace document');
  }

  // Delete the old object only once the row points at the new one.
  await deleteKnowledgeFileObjects([document.storageKey]);

  return updated;
}

export async function renameKnowledgeFile({
  agentId,
  workspaceId,
  documentId,
  name,
}: {
  agentId: string;
  workspaceId: string;
  documentId: string;
  name: string;
}): Promise<KnowledgeFile> {
  const agent = await loadOwnedAgent({ agentId, workspaceId });
  await loadOwnedDocument({ agentId: agent.id, documentId });

  const { error, data: updated } = await tryCatch(() =>
    updateKnowledgeFileWhileUnlocked({ id: documentId, agentId: agent.id, name }),
  );

  throwIfAgentLocked(error);
  if (error !== null || !updated) {
    logger.error('Failed to rename agent document', error);
    throw new InternalServerErrorException('Failed to rename document');
  }

  return updated;
}

/** Without re-uploading. */
export async function retryKnowledgeFile({
  agentId,
  workspaceId,
  documentId,
}: {
  agentId: string;
  workspaceId: string;
  documentId: string;
}): Promise<KnowledgeFile> {
  const agent = await loadOwnedAgent({ agentId, workspaceId });
  assertAgentUnlocked(agent);
  const document = await loadOwnedDocument({ agentId: agent.id, documentId });

  if (document.status !== 'failed') {
    throw new BadRequestException('Only a failed document can be retried');
  }

  const { error, data: updated } = await tryCatch(() =>
    reingestKnowledgeFile({ id: document.id, agentId: agent.id }),
  );

  throwIfAgentLocked(error);

  if (error !== null || !updated) {
    logger.error('Failed to reset agent document for retry', error);
    throw new InternalServerErrorException('Failed to retry document');
  }

  return updated;
}

/** Row and R2 object (best effort). */
export async function deleteKnowledgeFile({
  agentId,
  workspaceId,
  documentId,
}: {
  agentId: string;
  workspaceId: string;
  documentId: string;
}): Promise<void> {
  const agent = await loadOwnedAgent({ agentId, workspaceId });
  assertAgentUnlocked(agent);
  const document = await loadOwnedDocument({ agentId: agent.id, documentId });

  const { error } = await tryCatch(() =>
    deleteKnowledgeFileAndIndex({ id: document.id, agentId: agent.id }),
  );
  throwIfAgentLocked(error);
  if (error !== null) {
    logger.error('Failed to delete agent document', error);
    throw new InternalServerErrorException('Failed to delete document');
  }

  await deleteKnowledgeFileObjects([document.storageKey]);
}
