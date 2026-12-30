import type { Media, TaskAttachmentWithMediaSummary, TaskWithDetails } from '@repo/database';
import {
  createTaskAttachment,
  deleteTaskAttachmentById,
  getTaskAttachmentById,
  getTaskAttachmentsByTaskId,
  getTaskById,
} from '@repo/database';
import { logger } from '@repo/logger';
import {
  deleteMediaIfUnreferenced,
  DOCUMENT_KINDS,
  IMAGE_KINDS,
  isExtractableKind,
  sniffMediaKind,
  storeMedia,
  type MediaKind,
  type SniffedMedia,
} from '@repo/media';
import { buildExtractMediaTextJob, queue } from '@repo/queue';
import { tryCatch } from '@repo/utils';
import {
  BadRequestException,
  InternalServerErrorException,
  NotFoundException,
  TaskRunActiveException,
} from '../exceptions';
import {
  MAX_FILES_PER_UPLOAD_REQUEST,
  MAX_UPLOAD_FILE_BYTES,
  MAX_UPLOAD_FILE_MB,
} from '../utils/upload-limits';

// Text is not extracted inline: the worker does it after upload.

const TASK_ATTACHMENT_ACCEPTED_KINDS: readonly MediaKind[] = [...IMAGE_KINDS, ...DOCUMENT_KINDS];

type TaskAttachmentValidation = SniffedMedia | { error: string };

/** Type is sniffed from content, never the client's `file.type`. */
function validateTaskAttachmentFile({
  filename,
  fileSize,
  buffer,
}: {
  filename: string;
  fileSize: number;
  buffer: Buffer;
}): TaskAttachmentValidation {
  if (fileSize === 0) {
    return { error: `"${filename}" is empty` };
  }

  if (fileSize > MAX_UPLOAD_FILE_BYTES) {
    return { error: `"${filename}" is larger than ${MAX_UPLOAD_FILE_MB} MB` };
  }

  const sniffed = sniffMediaKind(buffer, filename, { accept: TASK_ATTACHMENT_ACCEPTED_KINDS });

  if (!sniffed) {
    return {
      error: `"${filename}" is not a supported file type (png, jpeg, webp, pdf, docx, pptx, xlsx, csv, txt, md)`,
    };
  }

  return sniffed;
}

interface ValidatedTaskAttachmentFile {
  file: File;
  buffer: Buffer;
  sniffed: SniffedMedia;
}

/** Extractable kinds start as 'pending' for the worker. */
async function storeTaskAttachmentFile({
  workspaceId,
  file,
  buffer,
  sniffed,
}: {
  workspaceId: string;
  file: File;
  buffer: Buffer;
  sniffed: SniffedMedia;
}): Promise<Media> {
  return storeMedia({
    owner: { workspaceId },
    buffer,
    filename: file.name,
    kind: sniffed.kind,
    origin: 'uploaded',
    textExtractionStatus: isExtractableKind(sniffed.kind) ? 'pending' : null,
  });
}

/** A failure only logs: the worker sweep retries pending rows. */
async function enqueueMediaTextExtractions(mediaRows: Media[]): Promise<void> {
  const pendingMediaIds = mediaRows
    .filter((mediaRow) => mediaRow.textExtractionStatus === 'pending')
    .map((mediaRow) => mediaRow.id);

  if (pendingMediaIds.length === 0) {
    return;
  }

  const { error } = await tryCatch(() =>
    queue.mediaTextExtraction().addBulk(pendingMediaIds.map(buildExtractMediaTextJob)),
  );

  if (error !== null) {
    logger.error(
      `Failed to enqueue text extraction for media ${pendingMediaIds.join(', ')}`,
      error,
    );
  }
}

async function loadOwnedTask({
  workspaceId,
  taskId,
}: {
  workspaceId: string;
  taskId: string;
}): Promise<TaskWithDetails> {
  const { error, data: taskRecord } = await tryCatch(() =>
    getTaskById({ id: taskId, workspaceId }),
  );

  if (error !== null) {
    logger.error(`Failed to load task ${taskId}`, error);
    throw new InternalServerErrorException('Failed to load task');
  }

  if (!taskRecord) {
    throw new NotFoundException('Task not found');
  }

  return taskRecord;
}

/** An agent run reads the attachments, so they are locked with the task. */
async function loadTaskOpenForEdit(scope: { workspaceId: string; taskId: string }): Promise<void> {
  const taskRecord = await loadOwnedTask(scope);
  if (taskRecord.activeRun) throw new TaskRunActiveException();
}

/** All-or-nothing: one invalid file rejects the batch. */
export async function uploadTaskAttachments({
  workspaceId,
  taskId,
  files,
}: {
  workspaceId: string;
  taskId: string;
  files: File[];
}): Promise<TaskAttachmentWithMediaSummary[]> {
  await loadTaskOpenForEdit({ workspaceId, taskId });

  if (files.length === 0) {
    throw new BadRequestException('At least one file is required');
  }

  if (files.length > MAX_FILES_PER_UPLOAD_REQUEST) {
    throw new BadRequestException(`At most ${MAX_FILES_PER_UPLOAD_REQUEST} files per request`);
  }

  // Validate every file before storing any.
  const validatedFiles: ValidatedTaskAttachmentFile[] = [];
  for (const file of files) {
    const buffer = Buffer.from(await file.arrayBuffer());
    const validation = validateTaskAttachmentFile({
      filename: file.name,
      fileSize: file.size,
      buffer,
    });

    if ('error' in validation) {
      throw new BadRequestException(validation.error);
    }

    validatedFiles.push({ file, buffer, sniffed: validation });
  }

  const { error: uploadError, data: stored } = await tryCatch(() =>
    Promise.all(
      validatedFiles.map((validated) => storeTaskAttachmentFile({ workspaceId, ...validated })),
    ),
  );

  if (uploadError !== null || !stored) {
    logger.error('Failed to upload task attachments to R2', uploadError);
    throw new InternalServerErrorException('Failed to upload attachments');
  }

  const { error: createError, data: created } = await tryCatch(() =>
    Promise.all(
      stored.map(async (mediaRow) => {
        const attachmentRow = await createTaskAttachment({ taskId, mediaId: mediaRow.id });
        return { ...attachmentRow, media: mediaRow };
      }),
    ),
  );

  if (createError !== null || !created) {
    logger.error('Failed to save task attachments', createError);
    throw new InternalServerErrorException('Failed to save attachments');
  }

  await enqueueMediaTextExtractions(created.map(({ media }) => media));

  return created;
}

export async function listTaskAttachments({
  workspaceId,
  taskId,
}: {
  workspaceId: string;
  taskId: string;
}): Promise<TaskAttachmentWithMediaSummary[]> {
  await loadOwnedTask({ workspaceId, taskId });

  const { error, data: attachments } = await tryCatch(() => getTaskAttachmentsByTaskId({ taskId }));

  if (error !== null || !attachments) {
    logger.error(`Failed to list task attachments for task ${taskId}`, error);
    throw new InternalServerErrorException('Failed to list attachments');
  }

  return attachments;
}

/** Checks attachment-to-task and media-to-workspace first. */
export async function removeTaskAttachment({
  workspaceId,
  taskId,
  attachmentId,
}: {
  workspaceId: string;
  taskId: string;
  attachmentId: string;
}): Promise<void> {
  await loadTaskOpenForEdit({ workspaceId, taskId });

  const { error, data: attachment } = await tryCatch(() =>
    getTaskAttachmentById({ id: attachmentId }),
  );

  if (error !== null) {
    logger.error(`Failed to load task attachment ${attachmentId}`, error);
    throw new InternalServerErrorException('Failed to load attachment');
  }

  if (
    !attachment ||
    attachment.taskId !== taskId ||
    attachment.media.ownerWorkspaceId !== workspaceId
  ) {
    throw new NotFoundException('Attachment not found');
  }

  const { error: deleteError } = await tryCatch(() =>
    deleteTaskAttachmentById({ id: attachment.id }),
  );

  if (deleteError !== null) {
    logger.error(`Failed to delete task attachment ${attachmentId}`, deleteError);
    throw new InternalServerErrorException('Failed to delete attachment');
  }

  await deleteMediaIfUnreferenced({ mediaIds: [attachment.mediaId] });
}
