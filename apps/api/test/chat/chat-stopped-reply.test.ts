import { languageModelStreamMock, resetProviderMocks, truncateAllTables } from '@repo/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import * as z from 'zod';
import { app } from '../../src/app';
import {
  isDone,
  isTextDelta,
  openSocket,
  scriptStalledStep,
  scriptToolCallStep,
  sendAbort,
  sendMessage,
  seedChat,
  startSocketServer,
  subscribe,
  textStart,
} from './chat-socket-fixtures';
import type { Frame, SeededChat, StreamPart } from './chat-socket-fixtures';

const partSchema = z.looseObject({ type: z.string(), state: z.string().optional() });
const messageSchema = z.strictObject({
  id: z.string(),
  role: z.string(),
  parts: z.array(partSchema),
  metadata: z.unknown().optional(),
});
const chatDetailSchema = z.strictObject({
  chat: z.looseObject({ messages: z.array(messageSchema).nullable() }),
});

let server: ReturnType<typeof Bun.serve>;

beforeAll(() => {
  server = startSocketServer();
});

afterAll(async () => {
  await server.stop(true);
});

beforeEach(async () => {
  resetProviderMocks();
  await truncateAllTables();
});

async function persistedMessages(chat: SeededChat) {
  const response = await app.request(`/workspace/${chat.workspaceId}/chat/${chat.chatId}`, {
    headers: { cookie: chat.cookieHeader },
  });
  return chatDetailSchema.parse(await response.json()).chat.messages ?? [];
}

const isStreamChunk = (chunkType: string) => (frame: Frame) =>
  z.looseObject({ type: z.literal(chunkType) }).safeParse(frame.payload).success;

/** Sends the next user message on the chat and waits for its run to end. */
async function sendFollowUp(chat: SeededChat, text: string): Promise<Frame[]> {
  const client = await openSocket(server, chat.cookieHeader);
  await subscribe(client, chat.channel);
  sendMessage(client, chat.channel, Bun.randomUUIDv7(), text);
  await client.waitFor(isDone);
  client.socket.close();
  return client.frames;
}

/** The prompt of the latest model call, as text. */
function lastModelPrompt(): string {
  const [options] = languageModelStreamMock.mock.calls.at(-1) ?? [];
  return JSON.stringify(options?.prompt);
}

/** Sends a message, waits until the reply has started, stops it and waits for the run to end. */
async function sendAndStop(chat: SeededChat, waitForStart: (frame: Frame) => boolean) {
  const chatRunId = Bun.randomUUIDv7();
  const client = await openSocket(server, chat.cookieHeader);
  await subscribe(client, chat.channel);
  sendMessage(client, chat.channel, chatRunId);
  await client.waitFor(waitForStart);
  sendAbort(client, chat.channel, chatRunId);
  await client.waitFor(isDone);
  client.socket.close();
}

describe('a stopped reply', () => {
  test('keeps the text the user saw and is marked as stopped', async () => {
    const chat = await seedChat();
    scriptStalledStep(textStart('seen', 'Half an answ'));

    await sendAndStop(chat, isTextDelta);

    const [userMessage, reply] = await persistedMessages(chat);
    expect(userMessage?.role).toBe('user');
    expect(reply?.role).toBe('assistant');
    expect(reply?.parts.filter((part) => part.type === 'text')).toMatchObject([
      { text: 'Half an answ' },
    ]);
    expect(reply?.metadata).toEqual({ endedBy: 'stop' });
  });

  test('is not saved when it stopped before any text, and the user message stays', async () => {
    const chat = await seedChat();
    scriptStalledStep([{ type: 'stream-start', warnings: [] }]);

    await sendAndStop(chat, isStreamChunk('start'));

    const messages = await persistedMessages(chat);
    expect(messages.map((message) => message.role)).toEqual(['user']);
  });

  test('drops a tool call that had no result, and the next turn streams normally', async () => {
    const chat = await seedChat();
    const unfinishedToolCall: StreamPart[] = [
      ...textStart('seen', 'Let me look'),
      { type: 'text-end', id: 'seen' },
      { type: 'tool-input-start', id: 'call-open', toolName: 'googleDriveSearch' },
      { type: 'tool-input-delta', id: 'call-open', delta: '{"query":"rep' },
    ];
    scriptStalledStep(unfinishedToolCall);

    await sendAndStop(chat, isStreamChunk('tool-input-start'));

    const [, reply] = await persistedMessages(chat);
    expect(reply?.parts.map((part) => part.type)).not.toContain('tool-googleDriveSearch');
    expect(reply?.parts.filter((part) => part.type === 'text')).toMatchObject([
      { text: 'Let me look' },
    ]);

    const chatRunId = Bun.randomUUIDv7();
    const client = await openSocket(server, chat.cookieHeader);
    await subscribe(client, chat.channel);
    sendMessage(client, chat.channel, chatRunId, 'Go on');
    await client.waitFor(isDone);
    expect(client.frames.filter((frame) => frame.type === 'error')).toEqual([]);
    expect(client.frames.some(isTextDelta)).toBe(true);
    client.socket.close();
  });

  test('keeps a tool call that finished before the stop', async () => {
    const chat = await seedChat({ withDriveReadTool: true });
    scriptToolCallStep(
      'googleDriveSearch',
      { query: 'report' },
      { inputTokens: 40, outputTokens: 8 },
    );
    scriptStalledStep(textStart('after', 'Found it, so'));

    await sendAndStop(chat, isTextDelta);

    const [, reply] = await persistedMessages(chat);
    const toolPart = reply?.parts.find((part) => part.type === 'tool-googleDriveSearch');
    expect(toolPart?.state).toBe('output-available');
    expect(reply?.metadata).toEqual({ endedBy: 'stop' });
  });

  test('lets the user continue after a stop before any text, with both messages sent to the model', async () => {
    const chat = await seedChat();
    scriptStalledStep([{ type: 'stream-start', warnings: [] }]);
    await sendAndStop(chat, isStreamChunk('start'));

    const frames = await sendFollowUp(chat, 'Second question');

    expect(frames.filter((frame) => frame.type === 'error')).toEqual([]);
    expect(frames.some(isTextDelta)).toBe(true);
    expect(lastModelPrompt()).toContain('Hello');
    expect(lastModelPrompt()).toContain('Second question');
  });

  test('lets the user continue after a stop with text, with the stopped text sent to the model', async () => {
    const chat = await seedChat();
    scriptStalledStep(textStart('seen', 'Half an answ'));
    await sendAndStop(chat, isTextDelta);

    const frames = await sendFollowUp(chat, 'Second question');

    expect(frames.filter((frame) => frame.type === 'error')).toEqual([]);
    expect(frames.some(isTextDelta)).toBe(true);
    expect(lastModelPrompt()).toContain('Half an answ');
    expect(lastModelPrompt()).toContain('Second question');
  });
});
