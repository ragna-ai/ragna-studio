import { buildAgentToolset } from '@repo/ai';
import { getMemoryByAgentId, upsertMemory } from '@repo/database';
import { seedAuthenticatedUser, seedTokenPricedAiModel, truncateAllTables } from '@repo/testing';
import { beforeEach, describe, expect, test } from 'bun:test';
import * as z from 'zod';
import { app } from '../../src/app';
import { stubToolExecutionOptions } from '../stub-tool-execution-options';

const createdAgentSchema = z.object({ agent: z.object({ id: z.string() }) });
const savedSchema = z.strictObject({ ok: z.literal(true) });
const failureSchema = z.strictObject({ status: z.string(), message: z.string() });

async function setUpMemoryTool() {
  const { userId, workspaceId, cookieHeader } = await seedAuthenticatedUser();
  const { aiModelId } = await seedTokenPricedAiModel();
  const response = await app.request(`/workspace/${workspaceId}/agent`, {
    method: 'POST',
    headers: { cookie: cookieHeader, 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Rememberer', aiModelId, systemPrompt: 'You are helpful.' }),
  });
  const { agent } = createdAgentSchema.parse(await response.json());
  const tools = buildAgentToolset([{ id: 'memory' }], {
    userId,
    agentId: agent.id,
    workspaceId,
  });
  const execute = tools.memory?.execute;
  if (!execute) {
    throw new Error('memory tool has no execute');
  }
  return {
    agentId: agent.id,
    remember: (input: Record<string, string>) => execute(input, stubToolExecutionOptions),
  };
}

const MEMORY_LIMIT = 30_000;

async function storedMemory(agentId: string) {
  const memory = await getMemoryByAgentId({ agentId });
  return memory?.content;
}

describe('memory tool', () => {
  beforeEach(async () => {
    await truncateAllTables();
  });

  test('appends a fact to the memory document', async () => {
    const { agentId, remember } = await setUpMemoryTool();

    savedSchema.parse(await remember({ action: 'append', text: 'Likes tea' }));
    savedSchema.parse(await remember({ action: 'append', text: 'Lives in Berlin' }));

    const memory = await getMemoryByAgentId({ agentId });
    expect(memory?.content).toBe('Likes tea\n\nLives in Berlin');
  });

  test('reports invalid input when append has no text', async () => {
    const { remember } = await setUpMemoryTool();

    const result = failureSchema.parse(await remember({ action: 'append' }));

    expect(result.status).toBe('invalid_input');
  });

  test('reports not found when the text to replace is missing', async () => {
    const { remember } = await setUpMemoryTool();

    const result = failureSchema.parse(await remember({ action: 'replace', old: 'nothing' }));

    expect(result.status).toBe('not_found');
  });

  test('reports ambiguous when the text to replace matches twice', async () => {
    const { remember } = await setUpMemoryTool();
    await remember({ action: 'append', text: 'tea tea' });

    const result = failureSchema.parse(await remember({ action: 'replace', old: 'tea' }));

    expect(result.status).toBe('ambiguous');
  });

  test('appends up to the memory limit', async () => {
    const { agentId, remember } = await setUpMemoryTool();
    await upsertMemory({ agentId, content: 'a'.repeat(MEMORY_LIMIT - 3) });

    savedSchema.parse(await remember({ action: 'append', text: 'b' }));

    expect(await storedMemory(agentId)).toHaveLength(MEMORY_LIMIT);
  });

  test('refuses an append that would pass the memory limit and keeps the memory', async () => {
    const { agentId, remember } = await setUpMemoryTool();
    const content = 'a'.repeat(MEMORY_LIMIT - 3);
    await upsertMemory({ agentId, content });

    const result = failureSchema.parse(await remember({ action: 'append', text: 'bb' }));

    expect(result.status).toBe('invalid_input');
    expect(result.message).toContain('30000');
    expect(result.message).toContain('Shorten');
    expect(await storedMemory(agentId)).toBe(content);
  });

  test('refuses a replace that would pass the memory limit', async () => {
    const { agentId, remember } = await setUpMemoryTool();
    const content = `x${'a'.repeat(MEMORY_LIMIT - 1)}`;
    await upsertMemory({ agentId, content });

    const result = failureSchema.parse(await remember({ action: 'replace', old: 'x', new: 'xy' }));

    expect(result.status).toBe('invalid_input');
    expect(await storedMemory(agentId)).toBe(content);
  });

  test('allows shortening a memory that is already over the limit', async () => {
    const { agentId, remember } = await setUpMemoryTool();
    await upsertMemory({ agentId, content: `remove me${'a'.repeat(MEMORY_LIMIT + 100)}` });

    savedSchema.parse(await remember({ action: 'replace', old: 'remove me' }));

    expect(await storedMemory(agentId)).toBe('a'.repeat(MEMORY_LIMIT + 100));
  });
});
