import { sql } from 'drizzle-orm';
import { boolean, check, index, integer, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import { chat } from './chat.schema';
import { primaryIdColumn } from './common.schema';
import { user } from './user.schema';
import { workspace } from './workspace.schema';

export type MediaOrigin = 'uploaded' | 'generated';
export type MediaTextExtractionStatus = 'pending' | 'ready' | 'failed';

// MEDIA

/**
 * Central record of every file in R2. Ownership
 * is a set of nullable FK columns instead of a mediable_type/id pair, so
 * cascade and the relations graph keep working; the check constraint below
 * enforces exactly one owner column is set. v1 only ever writes
 * ownerWorkspaceId (chat attachments are workspace-owned); ownerUserId is
 * reserved for the personal-library flow described in the PRD but unused
 * today.
 */
export const media = pgTable(
  'media',
  {
    id: primaryIdColumn,
    ownerUserId: text('owner_user_id').references(() => user.id, { onDelete: 'cascade' }),
    ownerWorkspaceId: text('owner_workspace_id').references(() => workspace.id, {
      onDelete: 'cascade',
    }),
    // Bucket the object lives in: s3ImagesBucketName (public, images) or
    // s3DocumentsBucketName (private, everything else). Kept on the row so
    // deletion never has to guess the bucket from the mime type.
    bucket: text('bucket').notNull(),
    storageKey: text('storage_key').notNull(),
    filename: text('filename').notNull(),
    mimeType: text('mime_type').notNull(),
    size: integer('size').notNull(),
    origin: text('origin').notNull().$type<MediaOrigin>(),
    // Chat fills it inline (docx/xlsx/txt/md/csv, up to 50,000 chars with a trailing
    // "[truncated]" marker). Task attachments get up to 100,000 chars from the worker.
    // Null for images, generated media and anything not extracted.
    extractedText: text('extracted_text'),
    // Null when no worker extraction was asked for (images, chat attachments, generated media).
    textExtractionStatus: text('text_extraction_status').$type<MediaTextExtractionStatus>(),
    extractedTextTruncated: boolean('extracted_text_truncated').default(false).notNull(),
    // Extraction starts so far; a file that keeps crashing the worker is failed instead of retried forever.
    textExtractionAttempts: integer('text_extraction_attempts').default(0).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('media_ownerWorkspaceId_idx').on(table.ownerWorkspaceId),
    index('media_pendingTextExtraction_idx')
      .on(table.createdAt)
      .where(sql`${table.textExtractionStatus} = 'pending'`),
    check(
      'media_exactly_one_owner_check',
      sql`num_nonnulls(${table.ownerUserId}, ${table.ownerWorkspaceId}) = 1`,
    ),
  ],
);

export type Media = typeof media.$inferSelect;
export type NewMedia = typeof media.$inferInsert;

// CHAT ATTACHMENT

/**
 * Links a chat to a media row. Deleting a chat
 * cascades its attachment rows; the media row itself is only removed once
 * its reference count across every link table (this is the only one in v1)
 * drops to zero, which media.service.ts (apps/api) drives explicitly. mediaId
 * has no onDelete action on purpose: a media row must never be deleted while
 * an attachment still points at it.
 */
export const chatAttachment = pgTable(
  'chat_attachments',
  {
    id: primaryIdColumn,
    chatId: text('chat_id')
      .notNull()
      .references(() => chat.id, { onDelete: 'cascade' }),
    mediaId: text('media_id')
      .notNull()
      .references(() => media.id),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('chatAttachment_chatId_idx').on(table.chatId),
    index('chatAttachment_mediaId_idx').on(table.mediaId),
  ],
);

export type ChatAttachment = typeof chatAttachment.$inferSelect;
export type NewChatAttachment = typeof chatAttachment.$inferInsert;

export type ChatAttachmentWithMedia = ChatAttachment & { media: Media };
