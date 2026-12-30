import type { ChatAttachment, Media, MediaListRow } from '@repo/database';
import {
  createChatAttachment,
  deleteChatAttachmentById,
  getChatAttachmentById,
  getChatById,
  getMediaVisibleToUser,
  getMediaVisibleToUserById,
} from '@repo/database';
import { logger } from '@repo/logger';
import {
  toChatUploadImageUrl,
  deleteMediaIfUnreferenced,
  DOCUMENT_KINDS,
  extractText,
  IMAGE_KINDS,
  MIME_TYPE_BY_MEDIA_KIND,
  sniffMediaKind,
  storeMedia,
  type MediaKind,
  type SniffedMedia,
} from '@repo/media';
import { downloadObjectBuffer } from '@repo/storage';
import { tryCatch } from '@repo/utils';
import {
  BadRequestException,
  InternalServerErrorException,
  NotFoundException,
} from '../exceptions';
import {
  MAX_FILES_PER_UPLOAD_REQUEST,
  MAX_UPLOAD_FILE_BYTES,
  MAX_UPLOAD_FILE_MB,
} from '../utils/upload-limits';

const EXTRACTED_TEXT_CHAR_CAP = 50_000;
const TRUNCATION_MARKER = '\n[truncated]';

// Images inline, documents as extracted text or (pdf) raw bytes.
const CHAT_ATTACHMENT_ACCEPTED_KINDS: readonly MediaKind[] = [...IMAGE_KINDS, ...DOCUMENT_KINDS];

// pdf goes to the model as bytes, so it is never extracted.
const TEXT_EXTRACTABLE_CHAT_MEDIA_KINDS: ReadonlySet<MediaKind> = new Set(
  DOCUMENT_KINDS.filter((kind) => kind !== 'pdf'),
);

type ChatAttachmentValidation = SniffedMedia | { error: string };

/** Type is sniffed from content, never the client's `file.type`. */
function validateChatAttachmentFile({
  filename,
  fileSize,
  buffer,
}: {
  filename: string;
  fileSize: number;
  buffer: Buffer;
}): ChatAttachmentValidation {
  if (fileSize === 0) {
    return { error: `"${filename}" is empty` };
  }

  if (fileSize > MAX_UPLOAD_FILE_BYTES) {
    return { error: `"${filename}" is larger than ${MAX_UPLOAD_FILE_MB} MB` };
  }

  const sniffed = sniffMediaKind(buffer, filename, { accept: CHAT_ATTACHMENT_ACCEPTED_KINDS });

  if (!sniffed) {
    return {
      error: `"${filename}" is not a supported file type (png, jpeg, webp, pdf, docx, pptx, xlsx, csv, txt, md)`,
    };
  }

  return sniffed;
}

interface ValidatedChatAttachmentFile {
  file: File;
  buffer: Buffer;
  sniffed: SniffedMedia;
}

function capExtractedText(text: string): string {
  return text.length > EXTRACTED_TEXT_CHAR_CAP
    ? `${text.slice(0, EXTRACTED_TEXT_CHAR_CAP)}${TRUNCATION_MARKER}`
    : text;
}

/** Images and pdf store no text. */
async function extractChatAttachmentText({
  buffer,
  kind,
}: {
  buffer: Buffer;
  kind: MediaKind;
}): Promise<string | null> {
  if (!TEXT_EXTRACTABLE_CHAT_MEDIA_KINDS.has(kind)) {
    return null;
  }

  const extractedText = await extractText({ buffer, kind });
  return capExtractedText(extractedText);
}

export interface StoredChatAttachmentFile {
  kind: MediaKind;
  mediaRow: Media;
}

export interface UploadedChatAttachment extends StoredChatAttachmentFile {
  attachmentRow: ChatAttachment;
}

/** Images go to the public bucket, everything else to the private one. */
async function storeChatAttachmentFile({
  workspaceId,
  file,
  buffer,
  sniffed,
}: {
  workspaceId: string;
  file: File;
  buffer: Buffer;
  sniffed: SniffedMedia;
}): Promise<StoredChatAttachmentFile> {
  const extractedText = await extractChatAttachmentText({ buffer, kind: sniffed.kind });

  const mediaRow = await storeMedia({
    owner: { workspaceId },
    buffer,
    filename: file.name,
    kind: sniffed.kind,
    origin: 'uploaded',
    extractedText,
  });

  return { kind: sniffed.kind, mediaRow };
}

/** Kept local: importing chat.service.ts would be circular. */
async function loadOwnedChat({
  userId,
  workspaceId,
  chatId,
}: {
  userId: string;
  workspaceId: string;
  chatId: string;
}): Promise<{ id: string }> {
  const { error, data: chatRecord } = await tryCatch(() =>
    getChatById({ chatId, userId, workspaceId }),
  );

  if (error !== null) {
    logger.error(`Failed to load chat ${chatId}`, error);
    throw new InternalServerErrorException('Failed to load chat');
  }

  if (!chatRecord) {
    throw new NotFoundException('Chat not found');
  }

  return chatRecord;
}

/** All-or-nothing: one invalid file rejects the batch. */
export async function uploadChatAttachments({
  userId,
  workspaceId,
  chatId,
  files,
}: {
  userId: string;
  workspaceId: string;
  chatId: string;
  files: File[];
}): Promise<UploadedChatAttachment[]> {
  await loadOwnedChat({ userId, workspaceId, chatId });

  if (files.length === 0) {
    throw new BadRequestException('At least one file is required');
  }

  if (files.length > MAX_FILES_PER_UPLOAD_REQUEST) {
    throw new BadRequestException(`At most ${MAX_FILES_PER_UPLOAD_REQUEST} files per request`);
  }

  // Validate every file before storing any.
  const validatedFiles: ValidatedChatAttachmentFile[] = [];
  for (const file of files) {
    const buffer = Buffer.from(await file.arrayBuffer());
    const validation = validateChatAttachmentFile({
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
      validatedFiles.map((validated) => storeChatAttachmentFile({ workspaceId, ...validated })),
    ),
  );

  if (uploadError !== null || !stored) {
    logger.error('Failed to upload chat attachments to R2', uploadError);
    throw new InternalServerErrorException('Failed to upload attachments');
  }

  const { error: createError, data: created } = await tryCatch(() =>
    Promise.all(
      stored.map(async ({ kind, mediaRow }) => {
        const attachmentRow = await createChatAttachment({ chatId, mediaId: mediaRow.id });
        return { kind, mediaRow, attachmentRow };
      }),
    ),
  );

  if (createError !== null || !created) {
    logger.error('Failed to save chat attachments', createError);
    throw new InternalServerErrorException('Failed to save attachments');
  }

  return created;
}

/** Checks attachment-to-chat and media-to-workspace first. */
export async function removeChatAttachment({
  userId,
  workspaceId,
  chatId,
  attachmentId,
}: {
  userId: string;
  workspaceId: string;
  chatId: string;
  attachmentId: string;
}): Promise<void> {
  await loadOwnedChat({ userId, workspaceId, chatId });

  const { error, data: attachment } = await tryCatch(() =>
    getChatAttachmentById({ id: attachmentId }),
  );

  if (error !== null) {
    logger.error(`Failed to load chat attachment ${attachmentId}`, error);
    throw new InternalServerErrorException('Failed to load attachment');
  }

  if (
    !attachment ||
    attachment.chatId !== chatId ||
    attachment.media.ownerWorkspaceId !== workspaceId
  ) {
    throw new NotFoundException('Attachment not found');
  }

  const { error: deleteError } = await tryCatch(() =>
    deleteChatAttachmentById({ id: attachment.id }),
  );

  if (deleteError !== null) {
    logger.error(`Failed to delete chat attachment ${attachmentId}`, deleteError);
    throw new InternalServerErrorException('Failed to delete attachment');
  }

  await deleteMediaIfUnreferenced({ mediaIds: [attachment.mediaId] });
}

export interface UploadedImageInput {
  mediaId: string;
  imgUrl: string;
}

/** Stays unreferenced until a generate call, so the sweep collects abandoned uploads. */
export async function storeWorkspaceImageInput({
  workspaceId,
  file,
}: {
  workspaceId: string;
  file: File;
}): Promise<UploadedImageInput> {
  if (file.size > MAX_UPLOAD_FILE_BYTES) {
    throw new BadRequestException(`Image must be ${MAX_UPLOAD_FILE_MB} MB or smaller`);
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const sniffed = sniffMediaKind(buffer, file.name, { accept: IMAGE_KINDS });

  if (!sniffed) {
    throw new BadRequestException('Unsupported image type. Use PNG, JPEG, or WEBP.');
  }

  const { error, data: mediaRow } = await tryCatch(() =>
    storeMedia({
      owner: { workspaceId },
      buffer,
      filename: file.name,
      kind: sniffed.kind,
      origin: 'uploaded',
    }),
  );

  if (error !== null || !mediaRow) {
    logger.error('Failed to store image input', error);
    throw new InternalServerErrorException('Failed to upload image');
  }

  return {
    mediaId: mediaRow.id,
    imgUrl: toChatUploadImageUrl({ ownerId: workspaceId, mediaId: mediaRow.id }),
  };
}

/** No pagination: a workspace's media library is modest. */
export async function listMediaForWorkspace({
  userId,
  workspaceId,
}: {
  userId: string;
  workspaceId: string;
}): Promise<MediaListRow[]> {
  const { error, data: mediaRows } = await tryCatch(() =>
    getMediaVisibleToUser({ workspaceId, userId }),
  );

  if (error !== null || !mediaRows) {
    logger.error(`Failed to list media for workspace ${workspaceId}`, error);
    throw new InternalServerErrorException('Failed to list media');
  }

  return mediaRows.toSorted((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
}

/** 404 also for media only a colleague's chat references. */
export async function getDownloadableMedia({
  userId,
  workspaceId,
  mediaId,
}: {
  userId: string;
  workspaceId: string;
  mediaId: string;
}): Promise<Media> {
  const { error, data: mediaRow } = await tryCatch(() =>
    getMediaVisibleToUserById({ id: mediaId, userId }),
  );

  if (error !== null) {
    logger.error(`Failed to load media ${mediaId}`, error);
    throw new InternalServerErrorException('Failed to load media');
  }

  if (!mediaRow || mediaRow.ownerWorkspaceId !== workspaceId) {
    throw new NotFoundException('Media not found');
  }

  return mediaRow;
}

/** 404 for another workspace's or a non-image row. */
export async function getOwnedImageMedia({
  userId,
  workspaceId,
  mediaId,
}: {
  userId: string;
  workspaceId: string;
  mediaId: string;
}): Promise<Media> {
  const mediaRow = await getDownloadableMedia({ userId, workspaceId, mediaId });
  const imageMimeTypes = IMAGE_KINDS.map((kind) => MIME_TYPE_BY_MEDIA_KIND[kind]);

  if (!imageMimeTypes.includes(mediaRow.mimeType)) {
    throw new NotFoundException('Media not found');
  }

  return mediaRow;
}

export interface MediaDownloadFile {
  bytes: Uint8Array;
  contentType: string;
  filename: string;
}

/** Documents are only reachable through this route. */
export async function downloadMedia({
  userId,
  workspaceId,
  mediaId,
}: {
  userId: string;
  workspaceId: string;
  mediaId: string;
}): Promise<MediaDownloadFile> {
  const mediaRow = await getDownloadableMedia({ userId, workspaceId, mediaId });

  const { error, data: object } = await tryCatch(() =>
    downloadObjectBuffer(mediaRow.bucket, mediaRow.storageKey),
  );

  if (error !== null || !object) {
    logger.error(`Failed to download media ${mediaId} from R2`, error);
    throw new InternalServerErrorException('Failed to download media');
  }

  return {
    bytes: object.buffer,
    contentType: mediaRow.mimeType,
    filename: mediaRow.filename,
  };
}
