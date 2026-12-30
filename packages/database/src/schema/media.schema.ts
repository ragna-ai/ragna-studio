import { sql } from 'drizzle-orm';
import { boolean, check, index, integer, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import { chat } from './chat.schema';
import { primaryIdColumn } from './common.schema';
import { user } from './user.schema';
import { workspace } from './workspace.schema';

export type MediaOrigin = 'uploaded' | 'generated';
export type MediaTextExtractionStatus = 'pending' | 'ready' | 'failed';

/** A check constraint enforces exactly one owner column. ownerUserId is unused today. */
export const media = pgTable(
  'media',
  {
    id: primaryIdColumn,
    ownerUserId: text('owner_user_id').references(() => user.id, { onDelete: 'cascade' }),
    ownerWorkspaceId: text('owner_workspace_id').references(() => workspace.id, {
      onDelete: 'cascade',
    }),
    // Stored so deletion never guesses the bucket from the mime type.
    bucket: text('bucket').notNull(),
    storageKey: text('storage_key').notNull(),
    filename: text('filename').notNull(),
    mimeType: text('mime_type').notNull(),
    size: integer('size').notNull(),
    origin: text('origin').notNull().$type<MediaOrigin>(),
    // Capped, with a "[truncated]" marker. Null when nothing was extracted.
    extractedText: text('extracted_text'),
    // Null when no worker extraction was requested.
    textExtractionStatus: text('text_extraction_status').$type<MediaTextExtractionStatus>(),
    extractedTextTruncated: boolean('extracted_text_truncated').default(false).notNull(),
    // Lets a file that keeps crashing the worker fail instead of retrying forever.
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

/** No onDelete on mediaId: media must never be deleted while an attachment points at it. */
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
