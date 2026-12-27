import * as z from 'zod';

// Strict response schemas of the /email routes, written out by hand so a changed body fails here.

const timestampShape = {
  createdAt: z.string(),
  updatedAt: z.string(),
  deletedAt: z.string().nullable(),
};

const syncStateSchema = z.enum(['idle', 'syncing', 'error', 'reauth_required']);
const integrationIdSchema = z.enum(['gmail', 'outlook-mail']);
const participantSchema = z.strictObject({ name: z.string().nullable(), email: z.string() });

const accountSummarySchema = z.strictObject({
  id: z.string(),
  integrationId: integrationIdSchema,
  email: z.string(),
  defaultAgentId: z.string().nullable(),
  syncState: syncStateSchema,
  lastSyncedAt: z.string().nullable(),
});

export const accountStatusResponseSchema = z.strictObject({
  connected: z.boolean(),
  account: accountSummarySchema.nullable(),
});

export const accountSyncResponseSchema = z.strictObject({ account: accountSummarySchema });

export const accountResponseSchema = z.strictObject({
  account: z.strictObject({
    id: z.string(),
    userId: z.string(),
    connectionId: z.string(),
    integrationId: integrationIdSchema,
    email: z.string(),
    syncCursor: z.string().nullable(),
    defaultAgentId: z.string().nullable(),
    syncState: syncStateSchema,
    lastSyncedAt: z.string().nullable(),
    ...timestampShape,
  }),
});

const categorySchema = z.strictObject({
  id: z.string(),
  accountId: z.string(),
  name: z.string(),
  description: z.string(),
  color: z.string(),
  autoDraft: z.boolean(),
  ...timestampShape,
});

export const categoryResponseSchema = z.strictObject({ category: categorySchema });
export const categoryListResponseSchema = z.strictObject({ categories: z.array(categorySchema) });

const senderSchema = z.strictObject({
  id: z.string(),
  accountId: z.string(),
  senderEmail: z.string(),
  ...timestampShape,
});

export const senderResponseSchema = z.strictObject({ sender: senderSchema });
export const senderListResponseSchema = z.strictObject({ senders: z.array(senderSchema) });

const draftAttachmentSchema = z.strictObject({
  providerMessageId: z.string().nullable(),
  providerAttachmentId: z.string(),
  filename: z.string(),
  mimeType: z.string(),
  size: z.number(),
  contentId: z.string().nullable(),
  inline: z.boolean(),
});

const draftSchema = z.strictObject({
  id: z.string(),
  accountId: z.string(),
  origin: z.enum(['ai', 'user']),
  kind: z.enum(['new', 'reply', 'forward']),
  threadId: z.string().nullable(),
  replyToMessageId: z.string().nullable(),
  agentId: z.string().nullable(),
  to: z.array(participantSchema),
  cc: z.array(participantSchema),
  bcc: z.array(participantSchema),
  subject: z.string().nullable(),
  content: z.string(),
  text: z.string(),
  quotedHtml: z.string().nullable(),
  quotedText: z.string().nullable(),
  attachments: z.array(draftAttachmentSchema),
  status: z.enum(['generating', 'ready', 'discarded', 'sent']),
  providerDraftId: z.string().nullable(),
  ...timestampShape,
});

export const draftResponseSchema = z.strictObject({ draft: draftSchema });
export const draftListResponseSchema = z.strictObject({ drafts: z.array(draftSchema) });

export const sendResponseSchema = z.strictObject({
  messageId: z.string(),
  threadId: z.string(),
});

const threadSummarySchema = z.strictObject({
  id: z.string(),
  subject: z.string().nullable(),
  snippet: z.string().nullable(),
  lastMessageAt: z.string().nullable(),
  participants: z.array(participantSchema),
  labelIds: z.array(z.string()),
  categoryId: z.string().nullable(),
  isUnread: z.boolean(),
  isStarred: z.boolean(),
  messageCount: z.number(),
});

export const threadListResponseSchema = z.strictObject({
  threads: z.array(threadSummarySchema),
  hasMore: z.boolean(),
});

export const searchResponseSchema = z.strictObject({
  threads: z.array(threadSummarySchema),
  nextPageToken: z.string().nullable(),
});

const messageHeaderShape = {
  id: z.string(),
  from: participantSchema,
  to: z.array(participantSchema),
  subject: z.string().nullable(),
  snippet: z.string().nullable(),
  sentAt: z.string(),
  isUnread: z.boolean(),
  isStarred: z.boolean(),
  labelIds: z.array(z.string()),
  categoryId: z.string().nullable(),
  needsReply: z.boolean(),
};

export const threadDetailResponseSchema = z.strictObject({
  thread: threadSummarySchema,
  messages: z.array(
    z.strictObject({
      ...messageHeaderShape,
      cc: z.array(participantSchema),
      body: z.strictObject({ text: z.string().nullable(), html: z.string().nullable() }),
    }),
  ),
});

const messageRowShape = {
  ...messageHeaderShape,
  accountId: z.string(),
  threadId: z.string(),
  providerMessageId: z.string(),
  cc: z.array(participantSchema).nullable(),
  folder: z.enum(['inbox', 'sent', 'archive', 'trash', 'spam', 'draft']),
  ...timestampShape,
};

export const messageResponseSchema = z.strictObject({
  message: z.strictObject(messageRowShape),
});

// A message whose provider call or flag update failed still carries its stored body.
export const threadActionResponseSchema = z.strictObject({
  messages: z.array(
    z.strictObject({
      ...messageRowShape,
      body: z
        .strictObject({
          messageId: z.string(),
          textBody: z.string().nullable(),
          htmlBody: z.string().nullable(),
          ...timestampShape,
        })
        .nullable()
        .optional(),
    }),
  ),
});

export const bulkTrashResponseSchema = z.strictObject({
  results: z.array(z.strictObject({ threadId: z.string(), ok: z.boolean() })),
});

export const attachmentListResponseSchema = z.strictObject({
  attachments: z.array(
    z.strictObject({
      partId: z.string(),
      attachmentId: z.string(),
      filename: z.string(),
      mimeType: z.string(),
      size: z.number(),
      contentId: z.string().optional(),
      inline: z.boolean(),
    }),
  ),
});
