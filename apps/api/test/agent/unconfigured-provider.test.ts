import { afterEach, describe, expect, test } from 'bun:test';
import * as z from 'zod';
import { startFakeOpenAiServer } from './support/fake-openai-server';
import type { FakeOpenAiServer } from './support/fake-openai-server';
import { runInOwnProcess } from './support/run-in-own-process';

const TEXT = 'Meet me at the station';
const SECRET_VALUE = 'vertex-private-key-value';

const resultSchema = z.strictObject({ error: z.string().nullable() });

interface ModelCall {
  kind: 'language' | 'image' | 'video' | 'embedding';
  provider: string;
  model: string;
}

/** A call to a provider whose base URL points at the fake server, so a sent request is recorded. */
interface RedirectedModelCall extends ModelCall {
  baseUrlVar: string;
  missingVar: string;
}

const REDIRECTED_CALLS: RedirectedModelCall[] = [
  {
    kind: 'language',
    provider: 'anthropic',
    model: 'claude-haiku-4-5',
    baseUrlVar: 'ANTHROPIC_API_BASE_URL',
    missingVar: 'ANTHROPIC_API_KEY',
  },
  {
    kind: 'language',
    provider: 'google-genai',
    model: 'gemini-2.5-flash',
    baseUrlVar: 'GOOGLE_GENAI_API_BASE_URL',
    missingVar: 'GOOGLE_GENAI_API_KEY',
  },
  {
    kind: 'language',
    provider: 'openai',
    model: 'gpt-5-mini',
    baseUrlVar: 'OPENAI_API_BASE_URL',
    missingVar: 'OPENAI_API_KEY',
  },
  {
    kind: 'language',
    provider: 'mistral',
    model: 'mistral-small-latest',
    baseUrlVar: 'MISTRAL_API_BASE_URL',
    missingVar: 'MISTRAL_API_KEY',
  },
  {
    kind: 'embedding',
    provider: 'openai',
    model: 'text-embedding-3-small',
    baseUrlVar: 'OPENAI_API_BASE_URL',
    missingVar: 'OPENAI_API_KEY',
  },
  {
    kind: 'embedding',
    provider: 'mistral',
    model: 'mistral-embed',
    baseUrlVar: 'MISTRAL_API_BASE_URL',
    missingVar: 'MISTRAL_API_KEY',
  },
  {
    kind: 'image',
    provider: 'openai',
    model: 'gpt-image-1',
    baseUrlVar: 'OPENAI_API_BASE_URL',
    missingVar: 'OPENAI_API_KEY',
  },
  {
    kind: 'image',
    provider: 'bfl',
    model: 'flux-pro-1.1',
    baseUrlVar: 'BFL_API_BASE_URL',
    missingVar: 'BFL_API_KEY',
  },
  {
    kind: 'video',
    provider: 'bfl',
    model: 'flux-video',
    baseUrlVar: 'BFL_API_BASE_URL',
    missingVar: 'BFL_API_KEY',
  },
];

interface UnreachableModelCall extends ModelCall {
  missingVars: string;
}

const CALLS_WITHOUT_AN_ADDRESS: UnreachableModelCall[] = [
  {
    kind: 'language',
    provider: 'local-llm',
    model: 'qwen3:8b',
    missingVars: 'LOCAL_LLM_API_BASE_URL',
  },
  {
    kind: 'embedding',
    provider: 'openai-compatible',
    model: 'nomic-embed-text',
    missingVars: 'EMBEDDING_API_BASE_URL',
  },
];

const VERTEX_KINDS = ['language', 'image', 'video'] as const;

const servers: FakeOpenAiServer[] = [];

function startServer(): FakeOpenAiServer {
  const server = startFakeOpenAiServer();
  servers.push(server);
  return server;
}

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.stop()));
});

async function callModel(
  { kind, provider, model }: ModelCall,
  env: Record<string, string>,
): Promise<string | null> {
  const result = await runInOwnProcess('model-call-run.ts', [kind, provider, model, TEXT], env);
  return resultSchema.parse(result).error;
}

describe('a model of a provider without its settings', () => {
  test.each(REDIRECTED_CALLS)(
    'sends nothing for the $kind model of $provider and names the missing setting',
    async (call) => {
      const server = startServer();

      const error = await callModel(call, { [call.baseUrlVar]: server.baseUrl });

      expect(server.requests).toEqual([]);
      expect(error).toBe(`Provider "${call.provider}" is not configured. Set ${call.missingVar}`);
    },
  );

  test.each(CALLS_WITHOUT_AN_ADDRESS)(
    'refuses the $kind model of $provider without a server address',
    async (call) => {
      const error = await callModel(call, {});

      expect(error).toBe(`Provider "${call.provider}" is not configured. Set ${call.missingVars}`);
    },
  );

  test.each(VERTEX_KINDS)(
    'names the missing Vertex settings of a %s model and no secret value',
    async (kind) => {
      const error = await callModel(
        { kind, provider: 'google-vertex', model: 'some-model' },
        { GOOGLE_VERTEX_PRIVATE_KEY: SECRET_VALUE },
      );

      expect(error).toBe(
        'Provider "google-vertex" is not configured. Set GOOGLE_VERTEX_PROJECT_ID, GOOGLE_VERTEX_LOCATION, GOOGLE_VERTEX_CLIENT_EMAIL',
      );
    },
  );
});

describe('a local server without a key', () => {
  test('still receives the text to embed', async () => {
    const server = startServer();

    const error = await callModel(
      { kind: 'embedding', provider: 'openai-compatible', model: 'nomic-embed-text' },
      { EMBEDDING_API_BASE_URL: server.baseUrl },
    );

    expect(error).toBeNull();
    expect(server.requests.map(({ path, authorization }) => [path, authorization])).toEqual([
      ['/v1/embeddings', null],
    ]);
  });
});
