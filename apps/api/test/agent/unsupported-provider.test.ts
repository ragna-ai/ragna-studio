import { logger } from '@repo/logger';
import {
  resetProviderMocks,
  seedAuthenticatedUser,
  seedCreditAccount,
  seedTokenPricedAiModel,
  truncateAllTables,
} from '@repo/testing';
import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import * as z from 'zod';
import { app } from '../../src/app';
import { runChatStream } from '../../src/services/chat.service';
import { chatResponseSchema } from '../chat/chat-schemas';
import { agentResponseSchema } from './agent-schemas';

const chunkSchema = z.looseObject({ type: z.string() });
const errorLog = spyOn(logger, 'error');

beforeEach(async () => {
  resetProviderMocks();
  await truncateAllTables();
});

afterEach(() => {
  errorLog.mockClear();
});

async function postJson(path: string, cookieHeader: string, body: object): Promise<unknown> {
  const response = await app.request(path, {
    method: 'POST',
    headers: { cookie: cookieHeader, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return response.json();
}

describe('chatting with a model of an unknown provider', () => {
  test('fails the run and logs which provider is unsupported', async () => {
    const { userId, workspaceId, cookieHeader } = await seedAuthenticatedUser();
    const { aiModelId } = await seedTokenPricedAiModel({ provider: 'local-lm' });
    await seedCreditAccount({ userId, balanceMicroCredits: 5_000_000n });
    const { agent } = agentResponseSchema.parse(
      await postJson(`/workspace/${workspaceId}/agent`, cookieHeader, {
        name: 'Assistant',
        aiModelId,
        systemPrompt: 'Be helpful.',
      }),
    );
    const { chat } = chatResponseSchema.parse(
      await postJson(`/workspace/${workspaceId}/chat`, cookieHeader, { agentId: agent.id }),
    );

    const chunks: unknown[] = [];
    await runChatStream(
      {
        chatId: chat.id,
        userId,
        message: { id: Bun.randomUUIDv7(), role: 'user', parts: [{ type: 'text', text: 'Hi' }] },
      },
      (chunk) => chunks.push(chunk),
    );

    expect(chunks.map((chunk) => chunkSchema.parse(chunk).type)).toContain('error');
    expect(errorLog.mock.calls.map((call) => call.map(String).join(' '))).toContainEqual(
      expect.stringContaining('Unsupported provider: local-lm'),
    );
  });
});
