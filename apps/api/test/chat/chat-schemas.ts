import * as z from 'zod';

export const chatSchema = z.strictObject({
  id: z.string(),
  userId: z.string(),
  workspaceId: z.string(),
  agentId: z.string(),
  title: z.string(),
  forkedFromChatId: z.string().nullable(),
  forkedFromMessageId: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  lastMessageAt: z.string(),
  deletedAt: z.string().nullable(),
});

export const chatAgentSchema = z.strictObject({
  id: z.string(),
  name: z.string(),
  icon: z.string().nullable(),
  tone: z.string().nullable(),
  imageUrl: z.string().nullable(),
  aiModel: z.strictObject({ id: z.string(), provider: z.string(), displayName: z.string() }),
});

const chatSummarySchema = z.strictObject({
  id: z.string(),
  title: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  lastMessageAt: z.string(),
  agent: chatAgentSchema,
  forkedFrom: z.strictObject({ chatId: z.string(), title: z.string() }).nullable(),
});

const chatMessageSchema = z.strictObject({
  id: z.string(),
  role: z.string(),
  parts: z.array(z.unknown()),
  // Passed through as stored, so any JSON value.
  metadata: z.unknown().optional(),
});

const chatDetailSchema = z.strictObject({
  id: z.string(),
  agent: chatAgentSchema,
  title: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  messages: z.array(chatMessageSchema).nullable(),
});

const chatSearchResultSchema = z.strictObject({
  id: z.string(),
  title: z.string(),
  titleMatched: z.boolean(),
  updatedAt: z.string(),
  agent: chatAgentSchema,
  messageSnippets: z.array(z.strictObject({ messageId: z.string(), snippet: z.string() })),
});

export const chatResponseSchema = z.strictObject({ chat: chatSchema });
export const chatDetailResponseSchema = z.strictObject({ chat: chatDetailSchema });
export const chatListResponseSchema = z.strictObject({
  chats: z.array(chatSummarySchema),
  meta: z.strictObject({ totalCount: z.number() }),
});
export const chatSearchResponseSchema = z.strictObject({
  results: z.array(chatSearchResultSchema),
  totalCount: z.number(),
});
export const chatAttachmentUploadResponseSchema = z.strictObject({
  attachments: z.array(
    z.strictObject({
      id: z.string(),
      mediaId: z.string(),
      filename: z.string(),
      mediaType: z.string(),
      size: z.number(),
      url: z.string(),
    }),
  ),
});
