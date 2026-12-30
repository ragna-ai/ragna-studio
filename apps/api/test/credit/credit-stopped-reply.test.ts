import { estimateTokenCount } from '@repo/ai-core';
import { db } from '@repo/database';
import { languageModelStreamMock, resetProviderMocks, truncateAllTables } from '@repo/testing';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  spyOn,
  test,
} from 'bun:test';
import * as z from 'zod';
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
} from '../chat/chat-socket-fixtures';
import type { SeededChat } from '../chat/chat-socket-fixtures';
import * as creditService from '../../src/services/credit.service';

const usageEventSchema = z.looseObject({
  usageSource: z.string(),
  inputTokens: z.number(),
  outputTokens: z.number(),
  refType: z.string().nullable(),
  refId: z.string().nullable(),
});

const SEEN_TEXT = 'Found it, so';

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

afterEach(() => {
  spyOn(creditService, 'assertCanSpend').mockRestore();
});

async function usageEvents() {
  const rows = await db.query.creditUsageEvent.findMany({ orderBy: { createdAt: 'asc' } });
  return z.array(usageEventSchema).parse(rows);
}

async function ledgerKeys(): Promise<string[]> {
  const rows = await db.query.creditLedger.findMany({ where: { kind: 'usage' } });
  return rows.map((row) => row.idempotencyKey);
}

/** Sends a message, waits until text arrived, then stops the run `abortCount` times. */
async function stopAfterText(chat: SeededChat, abortCount = 1): Promise<void> {
  const chatRunId = Bun.randomUUIDv7();
  const client = await openSocket(server, chat.cookieHeader);
  await subscribe(client, chat.channel);
  sendMessage(client, chat.channel, chatRunId);
  await client.waitFor(isTextDelta);
  for (let sent = 0; sent < abortCount; sent += 1) {
    sendAbort(client, chat.channel, chatRunId);
  }
  await client.waitFor(isDone);
  client.socket.close();
}

describe('charging a stopped reply', () => {
  test('charges the finished steps measured and the cut-off step as an estimate', async () => {
    const chat = await seedChat({ withDriveReadTool: true });
    scriptToolCallStep(
      'googleDriveSearch',
      { query: 'report' },
      { inputTokens: 100, outputTokens: 20 },
    );
    scriptStalledStep(textStart('after', SEEN_TEXT));

    await stopAfterText(chat);

    const events = await usageEvents();
    const measured = events.find((event) => event.usageSource === 'measured');
    const estimated = events.find((event) => event.usageSource === 'estimated');
    expect(events).toHaveLength(2);
    expect(measured).toMatchObject({ inputTokens: 100, outputTokens: 20, refType: 'chat' });
    expect(measured?.refId).toBe(chat.chatId);
    expect(estimated?.outputTokens).toBe(await estimateTokenCount(SEEN_TEXT));
    expect(estimated?.inputTokens).toBeGreaterThan(0);
    const keys = await ledgerKeys();
    expect(keys.filter((key) => /^chat:.+:measured$/.test(key))).toHaveLength(1);
    expect(keys.filter((key) => /^chat:.+:estimated$/.test(key))).toHaveLength(1);
  });

  test('charges only an estimate when the first step was cut off', async () => {
    const chat = await seedChat();
    scriptStalledStep(textStart('seen', SEEN_TEXT));

    await stopAfterText(chat);

    const events = await usageEvents();
    expect(events.map((event) => event.usageSource)).toEqual(['estimated']);
  });

  test('prices the estimate on the prompt the model was sent', async () => {
    const chat = await seedChat();
    scriptStalledStep(textStart('seen', SEEN_TEXT));

    await stopAfterText(chat);

    const [prompt] = languageModelStreamMock.mock.calls[0] ?? [];
    const [event] = await usageEvents();
    expect(event?.inputTokens).toBeGreaterThanOrEqual(
      await estimateTokenCount(JSON.stringify(prompt?.prompt)),
    );
  });

  test('charges nothing when the reply is stopped before the model call started', async () => {
    const chat = await seedChat();
    const chatRunId = Bun.randomUUIDv7();
    const client = await openSocket(server, chat.cookieHeader);
    await subscribe(client, chat.channel);

    sendAbort(client, chat.channel, chatRunId);
    sendMessage(client, chat.channel, chatRunId);
    await client.waitFor(isDone);
    client.socket.close();

    expect(languageModelStreamMock).not.toHaveBeenCalled();
    expect(await usageEvents()).toEqual([]);
  });

  test('charges nothing when credits are disabled, and the reply is still kept', async () => {
    const chat = await seedChat();
    spyOn(creditService, 'assertCanSpend').mockResolvedValue(null);
    scriptStalledStep(textStart('seen', SEEN_TEXT));

    await stopAfterText(chat);

    expect(await usageEvents()).toEqual([]);
    const reply = await db.query.chatMessage.findFirst({
      where: { chatId: chat.chatId, role: 'assistant' },
    });
    expect(reply?.metadata).toEqual({ endedBy: 'stop' });
  });

  test('charges a turn once even when the stop is sent twice', async () => {
    const chat = await seedChat();
    scriptStalledStep(textStart('seen', SEEN_TEXT));

    await stopAfterText(chat, 2);

    expect(await usageEvents()).toHaveLength(1);
  });
});
