import {
  seedAuthenticatedUser,
  seedCreditAccount,
  seedTokenPricedAiModel,
  truncateAllTables,
} from '@repo/testing';
import { beforeEach, describe, expect, test } from 'bun:test';
import { StatusCodes } from 'http-status-codes';
import * as z from 'zod';
import { ChatMessageConflictError, db, sql, upsertChatMessages } from '@repo/database';
import { chatMessage } from '@repo/database/schema';
import { app } from '../../src/app';
import { BadRequestException, ConflictException } from '../../src/exceptions';
import { runChatStream } from '../../src/services/chat.service';
import { seedOlderAndNewerChat } from './chat-fixtures';
import { seedChat } from './chat-socket-fixtures';

const SCRIPTED_REPLY = 'scripted model output';

const idResponseSchema = (key: 'agent' | 'chat') =>
  z.strictObject({ [key]: z.looseObject({ id: z.string() }) });

const messagePartSchema = z.union([
  z.strictObject({
    type: z.literal('text'),
    text: z.string(),
    state: z.literal('done').optional(),
  }),
  z.strictObject({ type: z.literal('step-start') }),
]);

const chatDetailSchema = z.strictObject({
  chat: z.strictObject({
    id: z.string(),
    agent: z.strictObject({
      id: z.string(),
      name: z.string(),
      icon: z.string().nullable(),
      tone: z.string().nullable(),
      imageUrl: z.string().nullable(),
      aiModel: z.strictObject({ id: z.string(), provider: z.string(), displayName: z.string() }),
    }),
    title: z.string(),
    createdAt: z.string(),
    updatedAt: z.string(),
    messages: z
      .array(
        z.strictObject({
          id: z.string(),
          role: z.string(),
          parts: z.array(messagePartSchema),
        }),
      )
      .nullable(),
  }),
});

const streamedChunkSchema = z.looseObject({ type: z.string(), delta: z.string().optional() });

async function postJson(path: string, cookieHeader: string, body: unknown): Promise<unknown> {
  const response = await app.request(path, {
    method: 'POST',
    headers: { cookie: cookieHeader, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  expect(response.status).toBe(StatusCodes.CREATED);
  return response.json();
}

interface ChatViewer {
  workspaceId: string;
  newerChatId: string;
  cookieHeader: string;
}

async function chatDetail(viewer: ChatViewer) {
  const response = await app.request(
    `/workspace/${viewer.workspaceId}/chat/${viewer.newerChatId}`,
    { headers: { cookie: viewer.cookieHeader } },
  );
  return chatDetailSchema.parse(await response.json());
}

async function userMessageTexts(viewer: ChatViewer): Promise<(string | null)[]> {
  const detail = await chatDetail(viewer);
  const userMessage = (detail.chat.messages ?? []).find((message) => message.role === 'user');
  return (userMessage?.parts ?? []).map((part) => (part.type === 'text' ? part.text : null));
}

describe('chat streaming', () => {
  beforeEach(async () => {
    await truncateAllTables();
  });

  test('streams the model reply and persists it as the assistant message', async () => {
    const { userId, workspaceId, cookieHeader } = await seedAuthenticatedUser();
    const { aiModelId } = await seedTokenPricedAiModel();
    await seedCreditAccount({ userId, balanceMicroCredits: 5_000_000n });

    const agentBody = await postJson(`/workspace/${workspaceId}/agent`, cookieHeader, {
      name: 'Assistant',
      aiModelId,
      systemPrompt: 'You are helpful.',
    });
    const agentId = idResponseSchema('agent').parse(agentBody).agent.id;
    const chatBody = await postJson(`/workspace/${workspaceId}/chat`, cookieHeader, { agentId });
    const chatId = idResponseSchema('chat').parse(chatBody).chat.id;

    const chunks: unknown[] = [];
    await runChatStream(
      {
        chatId,
        userId,
        message: { id: Bun.randomUUIDv7(), role: 'user', parts: [{ type: 'text', text: 'Hello' }] },
      },
      (chunk) => chunks.push(chunk),
    );

    const streamedText = chunks
      .map((chunk) => streamedChunkSchema.parse(chunk))
      .filter((chunk) => chunk.type === 'text-delta')
      .map((chunk) => chunk.delta)
      .join('');
    expect(streamedText).toBe(SCRIPTED_REPLY);

    const detailResponse = await app.request(`/workspace/${workspaceId}/chat/${chatId}`, {
      headers: { cookie: cookieHeader },
    });
    const detail = chatDetailSchema.parse(await detailResponse.json());
    const assistantMessage = (detail.chat.messages ?? []).find(
      (message) => message.role === 'assistant',
    );
    expect(
      assistantMessage?.parts.some((part) => part.type === 'text' && part.text === SCRIPTED_REPLY),
    ).toBe(true);
  });

  test('does not store message metadata that is not an object', async () => {
    const { userId, workspaceId, cookieHeader, chatId } = await seedChat();

    await runChatStream(
      {
        chatId,
        userId,
        message: {
          id: Bun.randomUUIDv7(),
          role: 'user',
          parts: [{ type: 'text', text: 'Hello' }],
          metadata: 'plain text',
        },
      },
      () => {},
    );

    const [storedMessage] = await db
      .select({ metadata: chatMessage.metadata })
      .from(chatMessage)
      .where(sql`${chatMessage.chatId} = ${chatId} and ${chatMessage.role} = 'user'`);
    expect(storedMessage).toEqual({ metadata: null });

    const viewer = { workspaceId, cookieHeader, newerChatId: chatId };
    expect(await userMessageTexts(viewer)).toEqual(['Hello']);
  });

  test('leaves a message in another chat unchanged when a new message reuses its id', async () => {
    const author = await seedOlderAndNewerChat(await seedAuthenticatedUser());
    const otherUser = await seedOlderAndNewerChat(await seedAuthenticatedUser());
    const messageId = Bun.randomUUIDv7();

    await runChatStream(
      {
        chatId: author.newerChatId,
        userId: author.userId,
        message: { id: messageId, role: 'user', parts: [{ type: 'text', text: 'Original' }] },
      },
      () => {},
    );
    const reuse = runChatStream(
      {
        chatId: otherUser.newerChatId,
        userId: otherUser.userId,
        message: { id: messageId, role: 'user', parts: [{ type: 'text', text: 'Replaced' }] },
      },
      () => {},
    );

    await expect(reuse).rejects.toBeInstanceOf(ConflictException);
    expect(await userMessageTexts(author)).toEqual(['Original']);
  });

  test('refuses to save a message over one that belongs to another chat', async () => {
    const author = await seedOlderAndNewerChat(await seedAuthenticatedUser());
    const messageId = Bun.randomUUIDv7();
    await runChatStream(
      {
        chatId: author.newerChatId,
        userId: author.userId,
        message: { id: messageId, role: 'user', parts: [{ type: 'text', text: 'Original' }] },
      },
      () => {},
    );

    const overwrite = upsertChatMessages([
      {
        id: messageId,
        chatId: author.olderChatId,
        role: 'user',
        parts: [{ type: 'text', text: 'Replaced' }],
      },
    ]);

    await expect(overwrite).rejects.toBeInstanceOf(ChatMessageConflictError);
    expect(await userMessageTexts(author)).toEqual(['Original']);
  });

  test.each(['assistant', 'system'] as const)(
    'rejects a new message whose role is %s',
    async (role) => {
      const user = await seedOlderAndNewerChat(await seedAuthenticatedUser());

      const run = runChatStream(
        {
          chatId: user.newerChatId,
          userId: user.userId,
          message: { id: Bun.randomUUIDv7(), role, parts: [{ type: 'text', text: 'Hello' }] },
        },
        () => {},
      );

      await expect(run).rejects.toBeInstanceOf(BadRequestException);
      expect((await chatDetail(user)).chat.messages).toBeNull();
    },
  );

  test('rejects a new message whose id is not a primary id', async () => {
    const user = await seedOlderAndNewerChat(await seedAuthenticatedUser());

    const run = runChatStream(
      {
        chatId: user.newerChatId,
        userId: user.userId,
        message: { id: 'user-message-1', role: 'user', parts: [{ type: 'text', text: 'Hello' }] },
      },
      () => {},
    );

    await expect(run).rejects.toBeInstanceOf(BadRequestException);
    expect((await chatDetail(user)).chat.messages).toBeNull();
  });
});
