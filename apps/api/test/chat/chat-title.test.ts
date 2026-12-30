import { config } from '@repo/config';
import {
  languageModelGenerateMock,
  resetProviderMocks,
  seedAuthenticatedUser,
  seedCreditAccount,
  seedTokenPricedAiModel,
  truncateAllTables,
} from '@repo/testing';
import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import type { Mock } from 'bun:test';
import { StatusCodes } from 'http-status-codes';
import * as z from 'zod';
import { app } from '../../src/app';
import { runChatStream } from '../../src/services/chat.service';

const SCRIPTED_TITLE = 'scripted model output';
const DEFAULT_TITLE = 'Chat';

const idResponseSchema = (key: 'agent' | 'chat') =>
  z.strictObject({ [key]: z.looseObject({ id: z.string() }) });
const chatDetailSchema = z.strictObject({ chat: z.looseObject({ title: z.string() }) });
const chunkSchema = z.looseObject({ type: z.string() });

interface TitleFixture {
  chatId: string;
  userId: string;
  workspaceId: string;
  cookieHeader: string;
}

async function postJson(path: string, cookieHeader: string, body: unknown): Promise<unknown> {
  const response = await app.request(path, {
    method: 'POST',
    headers: { cookie: cookieHeader, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  expect(response.status).toBe(StatusCodes.CREATED);
  return response.json();
}

async function seedNewChat(): Promise<TitleFixture> {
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
  return { chatId, userId, workspaceId, cookieHeader };
}

async function readTitle({ chatId, workspaceId, cookieHeader }: TitleFixture): Promise<string> {
  const response = await app.request(`/workspace/${workspaceId}/chat/${chatId}`, {
    headers: { cookie: cookieHeader },
  });
  return chatDetailSchema.parse(await response.json()).chat.title;
}

async function renameChat({ chatId, workspaceId, cookieHeader }: TitleFixture, title: string) {
  const response = await app.request(`/workspace/${workspaceId}/chat/${chatId}`, {
    method: 'PATCH',
    headers: { cookie: cookieHeader, 'content-type': 'application/json' },
    body: JSON.stringify({ title }),
  });
  expect(response.status).toBe(StatusCodes.OK);
}

const TITLE_PROMPT_MARKER = 'chat title generator';

type ModelCallOptions = Parameters<typeof languageModelGenerateMock>[0];
type LanguageResult = Awaited<ReturnType<typeof languageModelGenerateMock>>;

function isTitleCall({ prompt }: ModelCallOptions): boolean {
  return prompt.some(
    (message) =>
      message.role === 'system' && message.content.toLowerCase().includes(TITLE_PROMPT_MARKER),
  );
}

/** Lets `handleTitleCall` answer title calls; reply calls keep the default behaviour. */
function interceptTitleCalls(
  handleTitleCall: (options: ModelCallOptions) => Promise<LanguageResult>,
): void {
  const defaultImplementation = languageModelGenerateMock.getMockImplementation();
  if (!defaultImplementation) throw new Error('No default language model implementation');
  languageModelGenerateMock.mockImplementation((options) =>
    isTitleCall(options) ? handleTitleCall(options) : defaultImplementation(options),
  );
}

function delayTitleCallUntil(gate: Promise<void>): void {
  const defaultImplementation = languageModelGenerateMock.getMockImplementation();
  if (!defaultImplementation) throw new Error('No default language model implementation');
  interceptTitleCalls(async (options) => {
    await gate;
    return defaultImplementation(options);
  });
}

function failTitleCall(): void {
  interceptTitleCalls(() => Promise.reject(new Error('title model down')));
}

/** Runs the first turn; `onChunkType` sees every chunk type as it streams. */
async function runFirstTurn(
  { chatId, userId }: TitleFixture,
  onChunkType: (type: string) => void = () => undefined,
): Promise<{ type: string; data?: unknown }[]> {
  const chunks: { type: string; data?: unknown }[] = [];
  await runChatStream(
    {
      chatId,
      userId,
      message: { id: Bun.randomUUIDv7(), role: 'user', parts: [{ type: 'text', text: 'Hello' }] },
    },
    (chunk) => {
      const parsed = chunkSchema.parse(chunk);
      chunks.push(parsed);
      onChunkType(parsed.type);
    },
  );
  return chunks;
}

/** Points titles at Mistral and takes its key away. The agent's model keeps its provider. */
function removeTitleProviderKey(): Mock<typeof config.getSecret> {
  Object.defineProperty(config, 'chatTitleModelProvider', {
    get: () => 'mistral',
    configurable: true,
  });
  return spyOn(config, 'getSecret').mockImplementation((key) =>
    key === 'MISTRAL_API_KEY' ? '' : (process.env[key] ?? ''),
  );
}

describe('generated chat title', () => {
  let secretSpy: Mock<typeof config.getSecret> | undefined;

  beforeEach(async () => {
    await truncateAllTables();
    resetProviderMocks();
  });

  afterEach(() => {
    secretSpy?.mockRestore();
    Reflect.deleteProperty(config, 'chatTitleModelProvider');
  });

  test('answers and keeps the default title when the title provider is not set up', async () => {
    const fixture = await seedNewChat();
    secretSpy = removeTitleProviderKey();

    const chunks = await runFirstTurn(fixture);

    expect(chunks.some((chunk) => chunk.type === 'text-delta')).toBe(true);
    expect(chunks.some((chunk) => chunk.type === 'data-chatTitle')).toBe(false);
    expect(await readTitle(fixture)).toBe(DEFAULT_TITLE);
  });

  test('streams the title and saves it even when the reply finishes first', async () => {
    const fixture = await seedNewChat();
    let releaseTitle: () => void = () => undefined;
    delayTitleCallUntil(new Promise((resolve) => (releaseTitle = resolve)));

    const chunks = await runFirstTurn(fixture, (type) => {
      if (type === 'text-end') setTimeout(releaseTitle, 20);
    });

    const titleChunk = chunks.find((chunk) => chunk.type === 'data-chatTitle');
    expect(titleChunk?.data).toEqual({ title: SCRIPTED_TITLE });
    expect(await readTitle(fixture)).toBe(SCRIPTED_TITLE);
  });

  test('keeps the default title and completes the reply when the title model fails', async () => {
    const fixture = await seedNewChat();
    failTitleCall();

    const chunks = await runFirstTurn(fixture);

    expect(chunks.some((chunk) => chunk.type === 'text-delta')).toBe(true);
    expect(chunks.some((chunk) => chunk.type === 'data-chatTitle')).toBe(false);
    expect(await readTitle(fixture)).toBe(DEFAULT_TITLE);
  });

  test('keeps a rename made before the title was ready and writes no title part', async () => {
    const fixture = await seedNewChat();
    let releaseTitle: () => void = () => undefined;
    delayTitleCallUntil(new Promise((resolve) => (releaseTitle = resolve)));
    let renamed: Promise<void> = Promise.resolve();

    const chunks = await runFirstTurn(fixture, (type) => {
      if (type === 'text-end') {
        renamed = renameChat(fixture, 'My own title').then(releaseTitle);
      }
    });
    await renamed;

    expect(chunks.some((chunk) => chunk.type === 'data-chatTitle')).toBe(false);
    expect(await readTitle(fixture)).toBe('My own title');
  });
});
