import { afterEach, describe, expect, test } from 'bun:test';
import * as z from 'zod';
import { REPORTED_USAGE, startFakeOpenAiServer } from './support/fake-openai-server';
import type { FakeOpenAiServer } from './support/fake-openai-server';
import { runInOwnProcess } from './support/run-in-own-process';

const SCRIPT = 'local-llm-run.ts';

const chatResultSchema = z.strictObject({
  text: z.string(),
  inputTokens: z.number().optional(),
  outputTokens: z.number().optional(),
});

const servers: FakeOpenAiServer[] = [];

function startServer(options?: { answer: string }): FakeOpenAiServer {
  const server = startFakeOpenAiServer(options);
  servers.push(server);
  return server;
}

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.stop()));
});

describe('chat on a local model server', () => {
  test('sends the request to the configured server with the name of the model', async () => {
    const server = startServer();

    const result = await runInOwnProcess(SCRIPT, ['chat'], {
      LOCAL_LLM_API_BASE_URL: server.baseUrl,
    });

    expect(chatResultSchema.parse(result).text).toBe('Hi');
    expect(server.requests.map(({ path, body }) => [path, body.model])).toEqual([
      ['/v1/chat/completions', 'qwen3:8b'],
    ]);
  });

  test('sends no authorization header without a key', async () => {
    const server = startServer();

    await runInOwnProcess(SCRIPT, ['chat'], {
      LOCAL_LLM_API_BASE_URL: server.baseUrl,
      LOCAL_LLM_API_KEY: '',
    });

    expect(server.requests.map((request) => request.authorization)).toEqual([null]);
  });

  test('sends the key as a bearer token when one is set', async () => {
    const server = startServer();

    await runInOwnProcess(SCRIPT, ['chat'], {
      LOCAL_LLM_API_BASE_URL: server.baseUrl,
      LOCAL_LLM_API_KEY: 'local-key',
    });

    expect(server.requests.map((request) => request.authorization)).toEqual(['Bearer local-key']);
  });

  test('reports the token counts of a streamed answer', async () => {
    const server = startServer();

    const result = await runInOwnProcess(SCRIPT, ['chat'], {
      LOCAL_LLM_API_BASE_URL: server.baseUrl,
    });

    expect(server.requests[0]?.body.stream_options?.include_usage).toBe(true);
    expect(chatResultSchema.parse(result)).toEqual({
      text: 'Hi',
      inputTokens: REPORTED_USAGE.prompt_tokens,
      outputTokens: REPORTED_USAGE.completion_tokens,
    });
  });

  test('keeps chat and embeddings on their own servers', async () => {
    const chatServer = startServer();
    const embeddingServer = startServer();

    await runInOwnProcess(SCRIPT, ['chat-and-embed'], {
      LOCAL_LLM_API_BASE_URL: chatServer.baseUrl,
      EMBEDDING_PROFILE: 'openai-compatible',
      EMBEDDING_MODEL: 'nomic-embed-text',
      EMBEDDING_DIMENSIONS: '2',
      EMBEDDING_API_BASE_URL: embeddingServer.baseUrl,
    });

    expect(chatServer.requests.map((request) => request.path)).toEqual(['/v1/chat/completions']);
    expect(embeddingServer.requests.map((request) => request.path)).toEqual(['/v1/embeddings']);
  });

  test('sends the category names as a JSON schema when sorting email', async () => {
    const categoryNames = ['none', 'Invoices', 'Support'];
    const server = startServer({ answer: '{"category":"Invoices"}' });

    const result = await runInOwnProcess(SCRIPT, ['sort-email', ...categoryNames], {
      LOCAL_LLM_API_BASE_URL: server.baseUrl,
      EMAIL_CLASSIFY_MODEL_PROVIDER: 'local-llm',
      EMAIL_CLASSIFY_MODEL: 'qwen3:8b',
    });

    expect(result).toEqual({ category: 'Invoices' });
    expect(server.requests[0]?.body.response_format).toMatchObject({
      type: 'json_schema',
      json_schema: { schema: { properties: { category: { enum: categoryNames } } } },
    });
  });
});
