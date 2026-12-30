import { boolean, index, jsonb, pgTable, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';
import { agent } from './agent.schema';
import { primaryIdColumn, timestamps } from './common.schema';
import { integrationConnection } from './integration.schema';
import { user } from './user.schema';

/** Mirrors the integration catalog's mail ids, which this package can't import. */
export type EmailIntegrationId = 'gmail' | 'outlook-mail';

/** Duplicated from @repo/mail to avoid a dependency. */
export type EmailMessageFolder = 'inbox' | 'sent' | 'archive' | 'trash' | 'spam' | 'draft';

/** Credentials were rejected outright, not a transient failure. */
export type EmailAccountSyncState = 'idle' | 'syncing' | 'error' | 'reauth_required';

export interface EmailParticipant {
  name: string | null;
  email: string;
}

export type EmailDraftStatus = 'generating' | 'ready' | 'discarded' | 'sent';

/** Drives the sparkle badge and review-queue count only. */
export type EmailDraftOrigin = 'ai' | 'user';

/** `new` drafts have no thread yet. */
export type EmailDraftKind = 'new' | 'reply' | 'forward';

/** Metadata only. Mirrors StoredDraftAttachment in @repo/mail, which this package can't import. */
export interface EmailDraftAttachment {
  id: string;
  /** Set: still to copy from that message. Null: on the mailbox draft. */
  providerMessageId: string | null;
  providerAttachmentId: string;
  partId: string;
  filename: string;
  mimeType: string;
  size: number;
  contentId: string | null;
  inline: boolean;
}

/** OAuth tokens live on the integration connection. */
export const emailAccount = pgTable(
  'email_accounts',
  {
    id: primaryIdColumn,
    userId: text('user_id')
      .notNull()
      .unique()
      .references(() => user.id, { onDelete: 'cascade' }),
    connectionId: text('connection_id')
      .notNull()
      .references(() => integrationConnection.id, { onDelete: 'cascade' }),
    integrationId: text('integration_id').notNull().$type<EmailIntegrationId>(),
    email: text('email').notNull(),
    // Gmail historyId or Graph delta token. Null until the first sync.
    syncCursor: text('sync_cursor'),
    // Null until picked in email settings.
    defaultAgentId: text('default_agent_id').references(() => agent.id, {
      onDelete: 'set null',
    }),
    syncState: text('sync_state').notNull().$type<EmailAccountSyncState>().default('idle'),
    lastSyncedAt: timestamp('last_synced_at'),
    ...timestamps,
  },
  (table) => [
    index('emailAccount_defaultAgentId_idx').on(table.defaultAgentId),
    index('emailAccount_connectionId_idx').on(table.connectionId),
  ],
);

export type EmailAccount = typeof emailAccount.$inferSelect;
export type NewEmailAccount = typeof emailAccount.$inferInsert;

/** `description` goes into the classifier prompt as-is. */
export const emailCategory = pgTable(
  'email_categories',
  {
    id: primaryIdColumn,
    accountId: text('account_id')
      .notNull()
      .references(() => emailAccount.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    color: text('color').notNull(),
    autoDraft: boolean('auto_draft').notNull().default(false),
    ...timestamps,
  },
  (table) => [
    index('emailCategory_accountId_idx').on(table.accountId),
    uniqueIndex('emailCategory_accountId_name_idx').on(table.accountId, table.name),
  ],
);

export type EmailCategory = typeof emailCategory.$inferSelect;
export type NewEmailCategory = typeof emailCategory.$inferInsert;

export const emailAutoDraftSender = pgTable(
  'email_auto_draft_senders',
  {
    id: primaryIdColumn,
    accountId: text('account_id')
      .notNull()
      .references(() => emailAccount.id, { onDelete: 'cascade' }),
    senderEmail: text('sender_email').notNull(),
    ...timestamps,
  },
  (table) => [
    index('emailAutoDraftSender_accountId_idx').on(table.accountId),
    uniqueIndex('emailAutoDraftSender_accountId_senderEmail_idx').on(
      table.accountId,
      table.senderEmail,
    ),
  ],
);

export type EmailAutoDraftSender = typeof emailAutoDraftSender.$inferSelect;
export type NewEmailAutoDraftSender = typeof emailAutoDraftSender.$inferInsert;

export const emailThread = pgTable(
  'email_threads',
  {
    id: primaryIdColumn,
    accountId: text('account_id')
      .notNull()
      .references(() => emailAccount.id, { onDelete: 'cascade' }),
    providerThreadId: text('provider_thread_id').notNull(),
    subject: text('subject'),
    snippet: text('snippet'),
    lastMessageAt: timestamp('last_message_at'),
    participants: jsonb('participants').notNull().$type<EmailParticipant[]>().default([]),
    ...timestamps,
  },
  (table) => [
    index('emailThread_accountId_idx').on(table.accountId),
    uniqueIndex('emailThread_accountId_providerThreadId_idx').on(
      table.accountId,
      table.providerThreadId,
    ),
  ],
);

export type EmailThread = typeof emailThread.$inferSelect;
export type NewEmailThread = typeof emailThread.$inferInsert;

export const emailMessage = pgTable(
  'email_messages',
  {
    id: primaryIdColumn,
    accountId: text('account_id')
      .notNull()
      .references(() => emailAccount.id, { onDelete: 'cascade' }),
    threadId: text('thread_id')
      .notNull()
      .references(() => emailThread.id, { onDelete: 'cascade' }),
    providerMessageId: text('provider_message_id').notNull(),
    from: jsonb('from').notNull().$type<EmailParticipant>(),
    to: jsonb('to').notNull().$type<EmailParticipant[]>().default([]),
    cc: jsonb('cc').$type<EmailParticipant[]>().default([]),
    subject: text('subject'),
    snippet: text('snippet'),
    sentAt: timestamp('sent_at').notNull(),
    isUnread: boolean('is_unread').notNull().default(true),
    isStarred: boolean('is_starred').notNull().default(false),
    // The default only satisfies NOT NULL on old rows.
    folder: text('folder').notNull().$type<EmailMessageFolder>().default('inbox'),
    // Gmail label ids, or read-only Outlook category names.
    labelIds: jsonb('label_ids').notNull().$type<string[]>().default([]),
    // Null until classified.
    categoryId: text('category_id').references(() => emailCategory.id, {
      onDelete: 'set null',
    }),
    // Independent of whether auto-draft fired.
    needsReply: boolean('needs_reply').notNull().default(false),
    ...timestamps,
  },
  (table) => [
    index('emailMessage_accountId_idx').on(table.accountId),
    index('emailMessage_threadId_idx').on(table.threadId),
    index('emailMessage_categoryId_idx').on(table.categoryId),
    index('emailMessage_accountId_folder_idx').on(table.accountId, table.folder),
    uniqueIndex('emailMessage_accountId_providerMessageId_idx').on(
      table.accountId,
      table.providerMessageId,
    ),
  ],
);

export type EmailMessage = typeof emailMessage.$inferSelect;
export type NewEmailMessage = typeof emailMessage.$inferInsert;

/** Keyed by messageId so it cascades with its message. */
export const emailMessageBody = pgTable('email_message_bodies', {
  messageId: text('message_id')
    .primaryKey()
    .references(() => emailMessage.id, { onDelete: 'cascade' }),
  textBody: text('text_body'),
  htmlBody: text('html_body'),
  ...timestamps,
});

export type EmailMessageBody = typeof emailMessageBody.$inferSelect;
export type NewEmailMessageBody = typeof emailMessageBody.$inferInsert;

export const emailDraft = pgTable(
  'email_drafts',
  {
    id: primaryIdColumn,
    accountId: text('account_id')
      .notNull()
      .references(() => emailAccount.id, { onDelete: 'cascade' }),
    origin: text('origin').notNull().$type<EmailDraftOrigin>(),
    kind: text('kind').notNull().$type<EmailDraftKind>(),
    threadId: text('thread_id').references(() => emailThread.id, { onDelete: 'cascade' }),
    // The message replied to or forwarded. Null once purged; the draft survives.
    replyToMessageId: text('reply_to_message_id').references(() => emailMessage.id, {
      onDelete: 'set null',
    }),
    // Null for `origin: 'user'`. No onDelete, so the drafting agent stays resolvable.
    agentId: text('agent_id').references(() => agent.id),
    to: jsonb('to').notNull().$type<EmailParticipant[]>().default([]),
    cc: jsonb('cc').notNull().$type<EmailParticipant[]>().default([]),
    bcc: jsonb('bcc').notNull().$type<EmailParticipant[]>().default([]),
    subject: text('subject'),
    // HTML, canonical.
    content: text('content').notNull().default(''),
    // Written together with `content`, never derived at send time.
    text: text('text').notNull().default(''),
    // Kept out of `content` so sender HTML never enters the app's DOM. Server-written only, never via PATCH.
    quotedHtml: text('quoted_html'),
    // Same null semantics as `quotedHtml`.
    quotedText: text('quoted_text'),
    // Includes those not written to the mailbox draft yet.
    attachments: jsonb('attachments').notNull().$type<EmailDraftAttachment[]>().default([]),
    // Removed by the user, not yet written to the mailbox draft.
    removedAttachments: jsonb('removed_attachments')
      .notNull()
      .$type<EmailDraftAttachment[]>()
      .default([]),
    // Null: never read from the mailbox draft.
    attachmentsSyncedAt: timestamp('attachments_synced_at'),
    status: text('status').notNull().$type<EmailDraftStatus>().default('generating'),
    // Null until pushed. Stable across provider-side updates.
    providerDraftId: text('provider_draft_id'),
    ...timestamps,
  },
  (table) => [
    index('emailDraft_accountId_idx').on(table.accountId),
    index('emailDraft_threadId_idx').on(table.threadId),
    index('emailDraft_replyToMessageId_idx').on(table.replyToMessageId),
    index('emailDraft_agentId_idx').on(table.agentId),
    index('emailDraft_providerDraftId_idx').on(table.providerDraftId),
    uniqueIndex('emailDraft_accountId_providerDraftId_idx').on(
      table.accountId,
      table.providerDraftId,
    ),
  ],
);

export type EmailDraft = typeof emailDraft.$inferSelect;
export type NewEmailDraft = typeof emailDraft.$inferInsert;
