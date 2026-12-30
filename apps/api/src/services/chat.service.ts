import type { UIMessage, UIMessageStreamWriter } from '@repo/ai';
import {
  buildAgentInstructions,
  buildAgentToolset,
  buildCloudDriveToolApproval,
  convertToModelMessages,
  createUIMessageStream,
  generateChatTitle,
  isToolUIPart,
  safeValidateUIMessages,
  stepCountIs,
  streamText,
  toModelSettings,
  toUIMessageStream,
  withCachedInstructions,
  withCachedLastMessage,
  withDefaultProviderOptions,
} from '@repo/ai';
import {
  estimateTokenCount,
  getLanguageModel,
  normalizeUsage,
  type NormalizedUsage,
} from '@repo/ai-core';
import type {
  Chat,
  ChatSearchMatchedChat,
  ChatSearchMessageSnippet,
  CreditUsageSource,
  Media,
} from '@repo/database';
import {
  ChatMessageConflictError,
  DEFAULT_CHAT_TITLE,
  branchChat,
  createChat,
  deleteChat,
  getChatAttachmentsByChatId,
  getChatById,
  getChatByIdForUser,
  getChatCount,
  getChats,
  getChatSearchMatchCount,
  getChatSearchMatchedChats,
  getChatSearchMessageSnippetsForChats,
  settleCreditUsage,
  setGeneratedChatTitle,
  updateChatTitle,
  upsertChatMessages,
} from '@repo/database';
import { getToolApprovalSecret } from '@repo/crypto';
import { logger } from '@repo/logger';
import { deleteMediaIfUnreferenced } from '@repo/media';
import { downloadObjectBuffer } from '@repo/storage';
import { createPrimaryId, primaryIdSchema, tryCatch } from '@repo/utils';
import * as z from 'zod';
import {
  BadRequestException,
  ConflictException,
  InternalServerErrorException,
  NotFoundException,
} from '../exceptions';
import { chatRunStore, startChatRun, type ChatRun } from './chat-run.service';
import { toProblemDetails } from '../exceptions/problem-details';
import { answerPendingApprovals, denyOpenApprovals } from './chat-approval.service';
import { assertCanSpend } from './credit.service';

// Chats are private to their author, so access is scoped by userId and workspaceId.

export type ListedChat = Awaited<ReturnType<typeof getChats>>[number];

export interface ChatList {
  chats: ListedChat[];
  totalCount: number;
}

export async function listChatsForWorkspace({
  userId,
  workspaceId,
  page,
  limit,
  sort,
}: {
  userId: string;
  workspaceId: string;
  page: number;
  limit: number;
  sort: 'asc' | 'desc';
}): Promise<ChatList> {
  const offset = (page - 1) * limit;

  const { error: countError, data: totalCount } = await tryCatch(() =>
    getChatCount({ userId, workspaceId }),
  );

  if (countError !== null || totalCount === null) {
    logger.error(`Error counting chats for workspace ${workspaceId}`, countError);
    throw new InternalServerErrorException('Failed to count chats');
  }

  const { error, data: chats } = await tryCatch(() =>
    getChats({ userId, workspaceId, limit, offset, sort }),
  );

  if (error !== null || !chats) {
    logger.error(`Error listing chats for workspace ${workspaceId}`, error);
    throw new InternalServerErrorException('Failed to list chats');
  }

  return { chats, totalCount };
}

export interface ChatSearchHit {
  chat: ChatSearchMatchedChat;
  messageSnippets: ChatSearchMessageSnippet[];
}

export interface ChatSearch {
  results: ChatSearchHit[];
  totalCount: number;
}

/** One row per chat, newest match first. */
export async function searchChatsForWorkspace({
  userId,
  workspaceId,
  q,
  page,
  limit,
  snippetsPerChat,
  caseSensitive,
}: {
  userId: string;
  workspaceId: string;
  q: string;
  page: number;
  limit: number;
  snippetsPerChat: number;
  caseSensitive: boolean;
}): Promise<ChatSearch> {
  const offset = (page - 1) * limit;

  const { error: countError, data: totalCount } = await tryCatch(() =>
    getChatSearchMatchCount({ userId, workspaceId, query: q, caseSensitive }),
  );

  if (countError !== null || totalCount === null) {
    logger.error(`Error counting chat search matches for workspace ${workspaceId}`, countError);
    throw new InternalServerErrorException('Failed to search chats');
  }

  const { error, data: matchedChats } = await tryCatch(() =>
    getChatSearchMatchedChats({ userId, workspaceId, query: q, limit, offset, caseSensitive }),
  );

  if (error !== null || !matchedChats) {
    logger.error(`Error searching chats for workspace ${workspaceId}`, error);
    throw new InternalServerErrorException('Failed to search chats');
  }

  const { error: snippetsError, data: snippetRows } = await tryCatch(() =>
    getChatSearchMessageSnippetsForChats({
      userId,
      chatIds: matchedChats.map((matchedChat) => matchedChat.id),
      query: q,
      limit: snippetsPerChat,
      caseSensitive,
    }),
  );

  if (snippetsError !== null || !snippetRows) {
    logger.error(`Error fetching search snippets for workspace ${workspaceId}`, snippetsError);
    throw new InternalServerErrorException('Failed to search chats');
  }

  const snippetsByChatId = new Map<string, ChatSearchMessageSnippet[]>();
  for (const { chatId, messageId, snippet } of snippetRows) {
    const chatSnippets = snippetsByChatId.get(chatId) ?? [];
    chatSnippets.push({ messageId, snippet });
    snippetsByChatId.set(chatId, chatSnippets);
  }

  const results = matchedChats.map((chat) => ({
    chat,
    messageSnippets: snippetsByChatId.get(chat.id) ?? [],
  }));

  return { results, totalCount };
}

export type ChatDetail = NonNullable<Awaited<ReturnType<typeof getChatById>>>;

export async function getChatForWorkspace({
  userId,
  workspaceId,
  chatId,
}: {
  userId: string;
  workspaceId: string;
  chatId: string;
}): Promise<ChatDetail> {
  const { error, data: chatRecord } = await tryCatch(() =>
    getChatById({ chatId, userId, workspaceId }),
  );

  if (error !== null) {
    logger.error(`Error fetching chat ${chatId}`, error);
    throw new InternalServerErrorException('Failed to fetch chat');
  }

  if (!chatRecord) {
    throw new NotFoundException('Chat not found');
  }

  return chatRecord;
}

export async function createChatForWorkspace({
  workspaceId,
  userId,
  agentId,
}: {
  workspaceId: string;
  userId: string;
  agentId: string;
}): Promise<Chat> {
  const { error, data: chatRecord } = await tryCatch(() =>
    createChat({ userId, agentId, title: DEFAULT_CHAT_TITLE, workspaceId }),
  );

  if (error !== null) {
    logger.error(`Error creating chat for user ${userId}`, error);
    throw new InternalServerErrorException('Failed to create chat');
  }

  if (!chatRecord) {
    throw new NotFoundException('Agent not found');
  }

  return chatRecord;
}

/** The source chat is never modified. */
export async function branchChatForWorkspace({
  userId,
  workspaceId,
  chatId,
  messageId,
}: {
  userId: string;
  workspaceId: string;
  chatId: string;
  messageId: string;
}): Promise<Chat> {
  const { error, data: branchedChat } = await tryCatch(() =>
    branchChat({ chatId, userId, workspaceId, messageId }),
  );

  if (error !== null) {
    logger.error(`Error branching chat ${chatId}`, error);
    throw new InternalServerErrorException('Failed to branch chat');
  }

  if (!branchedChat) {
    throw new NotFoundException('Chat or message not found');
  }

  return branchedChat;
}

export async function renameChatForWorkspace({
  userId,
  workspaceId,
  chatId,
  title,
}: {
  userId: string;
  workspaceId: string;
  chatId: string;
  title: string;
}): Promise<Chat> {
  const { error, data: chatRecord } = await tryCatch(() =>
    updateChatTitle({ chatId, userId, workspaceId, title }),
  );

  if (error !== null) {
    logger.error(`Error renaming chat ${chatId}`, error);
    throw new InternalServerErrorException('Failed to rename chat');
  }

  if (!chatRecord) {
    throw new NotFoundException('Chat not found');
  }

  return chatRecord;
}

/** Capture mediaIds before the cascade deletes the attachment rows. */
export async function deleteChatForWorkspace({
  userId,
  workspaceId,
  chatId,
}: {
  userId: string;
  workspaceId: string;
  chatId: string;
}): Promise<void> {
  const { error: attachmentsError, data: attachments } = await tryCatch(() =>
    getChatAttachmentsByChatId({ chatId }),
  );

  if (attachmentsError !== null) {
    logger.error(`Failed to load attachments for chat ${chatId} before delete`, attachmentsError);
  }

  const { error, data: deleted } = await tryCatch(() =>
    deleteChat({ chatId, userId, workspaceId }),
  );

  if (error !== null) {
    logger.error(`Error deleting chat ${chatId}`, error);
    throw new InternalServerErrorException('Failed to delete chat');
  }

  if (!deleted) {
    throw new NotFoundException('Chat not found');
  }

  const mediaIds = new Set((attachments ?? []).map((attachment) => attachment.mediaId));
  for (const mediaId of mediaIds) {
    await deleteMediaIfUnreferenced({ mediaIds: [mediaId] });
  }
}

// Derived because apps/api doesn't depend on `ai` directly.
type ChatStreamChunk =
  ReturnType<typeof createUIMessageStream> extends ReadableStream<infer Chunk> ? Chunk : never;

export type ChatStreamChunkSink = (chunk: ChatStreamChunk) => void;

export type RunChatStreamParams = {
  chatId: string;
  userId: string;
  /** Only the newest message is used; history is rebuilt from the database. */
  message: unknown;
};

// Failed turns leave consecutive user messages, which some providers reject. Only the model-facing view is merged.
function mergeConsecutiveUserMessages(messages: UIMessage[]): UIMessage[] {
  const merged: UIMessage[] = [];

  for (const message of messages) {
    const previous = merged.at(-1);

    if (message.role === 'user' && previous?.role === 'user') {
      merged[merged.length - 1] = { ...previous, parts: [...previous.parts, ...message.parts] };
      continue;
    }

    merged.push(message);
  }

  return merged;
}

// Model-facing copy only: PDFs are inlined as base64, other documents become extracted text, removed attachments are dropped.

type UIMessagePartLike = UIMessage['parts'][number];
type FilePartLike = Extract<UIMessagePartLike, { type: 'file' }>;

const MEDIA_DOWNLOAD_URL_PATTERN = /\/media\/([^/]+)\/download/;

function extractMediaIdFromDownloadUrl(url: string): string | null {
  return MEDIA_DOWNLOAD_URL_PATTERN.exec(url)?.[1] ?? null;
}

function toExtractedTextPart(part: FilePartLike, media: Media): UIMessagePartLike {
  const filename = part.filename ?? media.filename;

  return {
    type: 'text',
    text: `<attached-file name="${filename}">\n${media.extractedText ?? ''}\n</attached-file>`,
  };
}

async function inlinePdfFilePart(
  part: FilePartLike,
  media: Media,
): Promise<UIMessagePartLike | null> {
  const { error, data: object } = await tryCatch(() =>
    downloadObjectBuffer(media.bucket, media.storageKey),
  );

  if (error !== null || !object) {
    logger.error(`Failed to download pdf attachment ${media.id} for model input`, error);
    return null;
  }

  return { ...part, url: `data:application/pdf;base64,${object.buffer.toString('base64')}` };
}

async function resolveModelFacingFilePart(
  part: UIMessagePartLike,
  attachmentsByMediaId: Map<string, Media>,
): Promise<UIMessagePartLike | null> {
  if (part.type !== 'file') {
    return part;
  }

  if (part.mediaType.startsWith('image/')) {
    return part;
  }

  const mediaId = extractMediaIdFromDownloadUrl(part.url);
  const media = mediaId ? attachmentsByMediaId.get(mediaId) : undefined;

  if (!media) {
    return null;
  }

  return media.mimeType === 'application/pdf'
    ? inlinePdfFilePart(part, media)
    : toExtractedTextPart(part, media);
}

async function resolveModelFacingUserMessage(
  message: UIMessage,
  attachmentsByMediaId: Map<string, Media>,
): Promise<UIMessage> {
  if (!message.parts.some((part) => part.type === 'file')) {
    return message;
  }

  const resolvedParts = await Promise.all(
    message.parts.map((part) => resolveModelFacingFilePart(part, attachmentsByMediaId)),
  );

  return {
    ...message,
    parts: resolvedParts.filter((part): part is UIMessagePartLike => part !== null),
  };
}

async function resolveModelFacingMessages(
  messages: UIMessage[],
  attachmentsByMediaId: Map<string, Media>,
): Promise<UIMessage[]> {
  if (attachmentsByMediaId.size === 0) {
    return messages;
  }

  return Promise.all(
    messages.map((message) =>
      message.role === 'user'
        ? resolveModelFacingUserMessage(message, attachmentsByMediaId)
        : message,
    ),
  );
}

const FINISHED_TOOL_STATES: readonly string[] = [
  'output-available',
  'output-error',
  'output-denied',
];

/** Drops tool calls without a result, which the model API rejects next turn. Null when nothing readable is left. */
function toStoppedReply(message: UIMessage): UIMessage | null {
  const parts = message.parts.filter(
    (part) => !isToolUIPart(part) || FINISHED_TOOL_STATES.includes(part.state),
  );
  const hasReadableContent = parts.some((part) =>
    part.type === 'text' || part.type === 'reasoning' ? part.text.length > 0 : isToolUIPart(part),
  );
  if (!hasReadableContent) {
    return null;
  }

  return {
    ...message,
    parts,
    metadata: { ...readMessageMetadata(message), endedBy: 'stop' },
  };
}

/** Anything but an object counts as none. */
function readMessageMetadata(message: UIMessage): Record<string, unknown> | null {
  const metadata = z.record(z.string(), z.unknown()).safeParse(message.metadata);
  return metadata.success ? metadata.data : null;
}

/** Known once the spend gate passed. */
interface ChatUsageBilling {
  userId: string;
  workspaceId: string;
  creditAccountId: string;
  aiModelId: string;
  chatId: string;
  streamStartedAt: number;
}

interface ChatUsageSettlement extends ChatUsageBilling {
  idempotencyKey: string;
  usage: NormalizedUsage;
  usageSource: CreditUsageSource;
}

/** Never fail a finished turn over settlement: the response is already streamed. */
async function settleChatUsage(settlement: ChatUsageSettlement): Promise<void> {
  const { usage } = settlement;
  const { error } = await tryCatch(() =>
    settleCreditUsage({
      userId: settlement.userId,
      workspaceId: settlement.workspaceId,
      creditAccountId: settlement.creditAccountId,
      aiModelId: settlement.aiModelId,
      feature: 'chat',
      refType: 'chat',
      refId: settlement.chatId,
      durationMs: Date.now() - settlement.streamStartedAt,
      idempotencyKey: settlement.idempotencyKey,
      usageSource: settlement.usageSource,
      billableInputTokens: usage.billableInputTokens,
      billableOutputTokens: usage.billableOutputTokens,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      reasoningTokens: usage.reasoningTokens,
      // noCacheInputTokens is deliberately left out: display-only.
      cacheReadTokens: usage.cacheReadTokens,
      cacheWriteTokens: usage.cacheWriteTokens,
    }),
  );

  if (error !== null) {
    logger.error(`Failed to settle credit usage for chat ${settlement.chatId}`, error);
  }
}

/** The step a stop interrupted. */
interface CutOffStep {
  prompt: string;
  seenOutput: string;
}

function serializePromptForEstimate(call: {
  instructions: unknown;
  messages: unknown;
  tools: unknown;
}): string {
  // Binary would serialize to one number per byte.
  return JSON.stringify(
    { instructions: call.instructions, messages: call.messages, tools: call.tools },
    (_key, value: unknown) => (value instanceof Uint8Array ? '[binary]' : value),
  );
}

/** The estimate has no cache-read share, so all input counts as uncached. */
async function estimateStepUsage(step: CutOffStep): Promise<NormalizedUsage> {
  const [inputTokens, outputTokens] = await Promise.all([
    estimateTokenCount(step.prompt),
    estimateTokenCount(step.seenOutput),
  ]);
  return {
    billableInputTokens: inputTokens,
    billableOutputTokens: outputTokens,
    inputTokens,
    outputTokens,
    reasoningTokens: 0,
    noCacheInputTokens: inputTokens,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
  };
}

function toChatMessageRow(message: UIMessage, chatId: string) {
  return {
    id: message.id,
    chatId,
    role: message.role,
    parts: message.parts,
    metadata: readMessageMetadata(message),
  };
}

// Auto-continue resends the persisted last message, so don't append it again.
function isEchoOfLastPersistedMessage(message: unknown, lastPersisted: { id: string } | undefined) {
  return (
    lastPersisted !== undefined &&
    typeof message === 'object' &&
    message !== null &&
    'id' in message &&
    message.id === lastPersisted.id
  );
}

const newUserMessageSchema = z.looseObject({ id: primaryIdSchema, role: z.literal('user') });

function isNewUserMessage(message: unknown): boolean {
  return newUserMessageSchema.safeParse(message).success;
}

interface GeneratedTitleStream {
  titlePromise: Promise<string>;
  chatId: string;
  userId: string;
  workspaceId: string;
  writer: UIMessageStreamWriter;
}

/** Never rejects. Skipped for the fallback title or a meanwhile rename. */
async function saveAndStreamGeneratedTitle({
  titlePromise,
  chatId,
  userId,
  workspaceId,
  writer,
}: GeneratedTitleStream): Promise<void> {
  const title = await titlePromise;
  if (title === DEFAULT_CHAT_TITLE) return;

  const { data: savedChat, error } = await tryCatch(() =>
    setGeneratedChatTitle({ chatId, userId, workspaceId, title }),
  );

  if (error !== null) {
    logger.error(`Error saving generated title for chat ${chatId}`, error);
    return;
  }
  if (!savedChat) return;

  writer.write({ type: 'data-chatTitle', data: { title }, transient: true });
}

// The client maps the problem type to its own text; never send server prose.
function toStreamErrorText(error: unknown): string {
  return toProblemDetails(error).type;
}

/** A run aborted before it began makes no model call or credit check. */
export async function streamChatRun(
  run: ChatRun,
  { chatId, userId, message }: RunChatStreamParams,
  onChunk: ChatStreamChunkSink,
): Promise<void> {
  const abortController = run.abortController;
  if (abortController.signal.aborted) {
    return;
  }

  const { error: userChatError, data: userChat } = await tryCatch(() =>
    getChatByIdForUser({ chatId, userId }),
  );

  if (userChatError !== null) {
    throw new InternalServerErrorException('Failed to fetch chat');
  }

  if (!userChat) {
    throw new NotFoundException('Chat not found');
  }

  const { agent } = userChat;

  // `null` means CREDITS_ENABLED is off.
  const creditSpendState = await assertCanSpend({
    workspaceId: userChat.workspaceId,
    pricing: agent.aiModel.pricing,
  });

  // Rebuild from persisted history rather than trusting the client's.
  const isEcho = isEchoOfLastPersistedMessage(message, userChat.messages.at(-1));
  if (!isEcho && !isNewUserMessage(message)) {
    throw new BadRequestException('Invalid messages format');
  }
  const validated = await safeValidateUIMessages({
    messages: isEcho ? userChat.messages : [...userChat.messages, message],
  });

  if (!validated.success) {
    logger.warn(`Invalid messages for chat ${chatId}`, validated.error);
    throw new BadRequestException('Invalid messages format');
  }

  const validUiMessages = validated.data;
  if (isEcho) answerPendingApprovals(validUiMessages, message);
  const deniedMessages = isEcho ? [] : denyOpenApprovals(validUiMessages);

  const { error: attachmentsError, data: chatAttachments } = await tryCatch(() =>
    getChatAttachmentsByChatId({ chatId: userChat.id }),
  );

  if (attachmentsError !== null || !chatAttachments) {
    logger.error(`Failed to load attachments for chat ${userChat.id}`, attachmentsError);
    throw new InternalServerErrorException('Failed to load chat attachments');
  }

  const attachmentsByMediaId = new Map(
    chatAttachments.map((attachment): [string, Media] => [attachment.mediaId, attachment.media]),
  );

  const modelFacingMessages = await resolveModelFacingMessages(
    mergeConsecutiveUserMessages(validUiMessages),
    attachmentsByMediaId,
  );
  const validModelMessages = await convertToModelMessages(modelFacingMessages);
  const { instructions, knowledgeScope } = await buildAgentInstructions({
    agentId: agent.id,
    workspaceId: agent.workspaceId,
    toolIds: agent.toolGrants.map((grant) => grant.id),
    systemPrompt: agent.systemPrompt,
    context: agent.context,
    defaultDatasetId: agent.defaultDatasetId,
  });

  const lastUiMessage = validUiMessages.at(-1);

  // Persist first: abort or error skips saving in `onEnd`, which would drop the user message.
  if (lastUiMessage?.role === 'user') {
    const rows = deniedMessages
      .concat(lastUiMessage)
      .map((entry) => toChatMessageRow(entry, userChat.id));
    const { error: persistError } = await tryCatch(() => upsertChatMessages(rows));

    if (persistError instanceof ChatMessageConflictError) {
      throw new ConflictException('Message id is already in use');
    }
    if (persistError !== null) {
      logger.error(`Failed to persist user message for chat ${userChat.id}`, persistError);
      throw new InternalServerErrorException('Failed to persist message');
    }
  }

  let titlePromise: Promise<string> | null = null;
  if (userChat.messages.length === 0 && lastUiMessage?.role === 'user') {
    titlePromise = generateChatTitle({ uiMessage: lastUiMessage });
  }

  logger.debug(`Processing messages for chat ${chatId}`, { messages: validUiMessages });

  const uiMessageStream = createUIMessageStream({
    originalMessages: validUiMessages,
    generateId: createPrimaryId,
    onError(error) {
      logger.error(`Error in chat stream for chat ${chatId}`, error);
      return toStreamErrorText(error);
    },
    execute: async ({ writer: dataStream }) => {
      const titleWritten = titlePromise
        ? saveAndStreamGeneratedTitle({
            titlePromise,
            chatId: userChat.id,
            userId,
            workspaceId: userChat.workspaceId,
            writer: dataStream,
          })
        : Promise.resolve();

      const streamStartedAt = Date.now();
      const modelSettings = toModelSettings(agent.settings);

      const tools = buildAgentToolset(agent.toolGrants, {
        writer: dataStream,
        userId,
        agentId: agent.id,
        workspaceId: userChat.workspaceId,
        knowledgeScope,
      });

      const toolApproval = buildCloudDriveToolApproval(tools);
      const needsApproval = Object.keys(toolApproval).length > 0;

      let cutOffStep: CutOffStep | null = null;
      // Gate and settlement are skipped together, or unchecked accounts would be charged.
      const usageBilling: ChatUsageBilling | null = creditSpendState
        ? {
            userId,
            workspaceId: userChat.workspaceId,
            creditAccountId: creditSpendState.creditAccountId,
            aiModelId: agent.aiModel.id,
            chatId: userChat.id,
            streamStartedAt,
          }
        : null;

      const result = streamText({
        abortSignal: abortController.signal,
        timeout: {
          totalMs: 600_000, // whole multi-step run; image tools can take minutes
          toolMs: 180_000, // single tool call (e.g. generating up to 4 images)
        },
        instructions: withCachedInstructions(instructions),
        messages: withCachedLastMessage(validModelMessages),
        model: getLanguageModel({
          provider: agent.aiModel.provider,
          model: agent.aiModel.model,
        }),
        providerOptions: withDefaultProviderOptions(),
        temperature: modelSettings.temperature,
        maxOutputTokens: modelSettings.maxOutputTokens,
        reasoning: modelSettings.reasoning,
        tools,
        toolApproval,
        experimental_toolApprovalSecret: needsApproval ? getToolApprovalSecret() : undefined,
        stopWhen: stepCountIs(15),
        onStart(st) {
          logger.debug('Request started', {
            callId: st.callId,
            modelId: st.modelId,
            runtimeContext: st.runtimeContext,
            instructions: st.instructions,
          });
        },
        async onEnd(res) {
          logger.debug('Request finished', {
            callId: res.callId,
            finishReason: res.finishReason,
            usage: res.usage,
          });

          // V1 charges nothing for errored turns.
          if (!usageBilling || res.finishReason === 'error') {
            return;
          }

          const normUsage = normalizeUsage(agent.aiModel.provider, res.steps);
          await settleChatUsage({
            ...usageBilling,
            idempotencyKey: `chat:${res.callId}`,
            usage: normUsage,
            usageSource: 'measured',
          });
        },
        onLanguageModelCallStart(call) {
          cutOffStep = {
            prompt: serializePromptForEstimate(call),
            seenOutput: '',
          };
        },
        onChunk({ chunk }) {
          if (cutOffStep && (chunk.type === 'text-delta' || chunk.type === 'reasoning-delta')) {
            cutOffStep.seenOutput += chunk.text;
          }
        },
        onStepEnd() {
          cutOffStep = null;
        },
        async onAbort(event) {
          logger.warn('Request aborted by user');
          if (!usageBilling) return;

          // The SDK reports no usage for the cut-off step, so estimate it.
          if (event.steps.length > 0) {
            await settleChatUsage({
              ...usageBilling,
              idempotencyKey: `chat:${event.callId}:measured`,
              usage: normalizeUsage(agent.aiModel.provider, event.steps),
              usageSource: 'measured',
            });
          }

          if (cutOffStep) {
            const estimatedUsage = await estimateStepUsage(cutOffStep);
            if (estimatedUsage.inputTokens + estimatedUsage.outputTokens > 0) {
              await settleChatUsage({
                ...usageBilling,
                idempotencyKey: `chat:${event.callId}:estimated`,
                usage: estimatedUsage,
                usageSource: 'estimated',
              });
            }
          }
        },
        onError(error) {
          logger.error('Error in chat stream', error);
        },
      });

      dataStream.merge(
        toUIMessageStream({
          stream: result.stream,
          originalMessages: validUiMessages,
          generateMessageId: createPrimaryId,
          sendReasoning: true,
          onError: toStreamErrorText,
        }),
      );

      await titleWritten;
    },
    async onEnd({ responseMessage, isAborted, finishReason, outcome }) {
      if (finishReason === 'error' || outcome.status === 'failed') {
        return;
      }

      const savedMessage = isAborted ? toStoppedReply(responseMessage) : responseMessage;
      if (!savedMessage) {
        return;
      }

      // Upsert by message id so retries don't duplicate.
      const { error } = await tryCatch(() =>
        upsertChatMessages([toChatMessageRow(savedMessage, userChat.id)]),
      );

      if (error !== null) {
        logger.error(`Failed to persist messages for chat ${userChat.id}`, error);
      }
    },
  });

  // `onEnd` has resolved by now, so a client that got `done` can reload the persisted messages.
  for await (const uiMessageChunk of uiMessageStream) {
    onChunk(uiMessageChunk);
  }
}

export async function runChatStream(
  params: RunChatStreamParams,
  onChunk: ChatStreamChunkSink,
): Promise<void> {
  const run = await startChatRun(params.chatId, createPrimaryId());
  try {
    await streamChatRun(run, params, onChunk);
    chatRunStore.finish(run, run.abortController.signal.aborted ? 'aborted' : 'done');
  } catch (error) {
    chatRunStore.finish(run, 'error');
    throw error;
  }
}
