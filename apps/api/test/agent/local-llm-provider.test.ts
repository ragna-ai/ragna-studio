import { afterEach, describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import * as z from 'zod';
import {
  REPORTED_USAGE,
  startFakeOpenAiServer,
  type FakeOpenAiServer,
} from './support/fake-openai-server';

const SUPPORT_DIR = join(import.meta.dir, 'support');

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

/** The env is complete and in production mode, so no `.env` value of the machine gets in. */
async function runInOwnProcess(args: string[], env: Record<string, string>): Promise<unknown> {
  const child = Bun.spawn([process.execPath, '--no-env-file', 'local-llm-run.ts', ...args], {
    cwd: SUPPORT_DIR,
    env: { NODE_ENV: 'production', ...env },
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  expect(exitCode, stderr).toBe(0);
  return JSON.parse(stdout.trim().split('\n').at(-1) ?? '');
}

describe('chat on a local model server', () => {
  test('sends the request to the configured server with the name of the model', async () => {
    const server = startServer();

    const result = await runInOwnProcess(['chat'], { LOCAL_LLM_API_BASE_URL: server.baseUrl });

    expect(chatResultSchema.parse(result).text).toBe('Hi');
    expect(server.requests.map(({ path, body }) => [path, body.model])).toEqual([
      ['/v1/chat/completions', 'qwen3:8b'],
    ]);
  });

  test('sends no authorization header without a key', async () => {
    const server = startServer();

    await runInOwnProcess(['chat'], {
      LOCAL_LLM_API_BASE_URL: server.baseUrl,
      LOCAL_LLM_API_KEY: '',
    });

    expect(server.requests.map((request) => request.authorization)).toEqual([null]);
  });

  test('sends the key as a bearer token when one is set', async () => {
    const server = startServer();

    await runInOwnProcess(['chat'], {
      LOCAL_LLM_API_BASE_URL: server.baseUrl,
      LOCAL_LLM_API_KEY: 'local-key',
    });

    expect(server.requests.map((request) => request.authorization)).toEqual(['Bearer local-key']);
  });

  test('reports the token counts of a streamed answer', async () => {
    const server = startServer();

    const result = await runInOwnProcess(['chat'], { LOCAL_LLM_API_BASE_URL: server.baseUrl });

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

    await runInOwnProcess(['chat-and-embed'], {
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

    const result = await runInOwnProcess(['sort-email', ...categoryNames], {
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
