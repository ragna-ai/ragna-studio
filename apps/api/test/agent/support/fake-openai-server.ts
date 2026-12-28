import * as z from 'zod';

const requestBodySchema = z.looseObject({
  model: z.string().optional(),
  stream: z.boolean().optional(),
  stream_options: z.looseObject({ include_usage: z.boolean().optional() }).optional(),
  response_format: z.unknown().optional(),
});

export interface RecordedRequest {
  path: string;
  authorization: string | null;
  body: z.infer<typeof requestBodySchema>;
}

export interface FakeOpenAiServer {
  baseUrl: string;
  requests: RecordedRequest[];
  stop: () => Promise<void>;
}

export const REPORTED_USAGE = { prompt_tokens: 11, completion_tokens: 7, total_tokens: 18 };

const CHUNK_BASE = { id: 'chatcmpl-1', object: 'chat.completion.chunk', created: 0, model: 'fake' };

/** Like a real server, reports usage in a stream only when the request asks for it. */
function streamedCompletion(includeUsage: boolean): Response {
  const chunks: object[] = [
    { ...CHUNK_BASE, choices: [{ index: 0, delta: { role: 'assistant', content: 'Hi' } }] },
    { ...CHUNK_BASE, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] },
  ];
  if (includeUsage) chunks.push({ ...CHUNK_BASE, choices: [], usage: REPORTED_USAGE });

  const events = chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join('');
  return new Response(`${events}data: [DONE]\n\n`, {
    headers: { 'content-type': 'text/event-stream' },
  });
}

function completion(content: string): Response {
  return Response.json({
    ...CHUNK_BASE,
    object: 'chat.completion',
    choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
    usage: REPORTED_USAGE,
  });
}

function embeddings(): Response {
  return Response.json({
    object: 'list',
    data: [{ object: 'embedding', index: 0, embedding: [0.1, 0.2] }],
    usage: { prompt_tokens: 1, total_tokens: 1 },
  });
}

/** An OpenAI-compatible server on a free port that records what it receives. */
export function startFakeOpenAiServer({ answer = 'Hi' } = {}): FakeOpenAiServer {
  const requests: RecordedRequest[] = [];
  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      const path = new URL(request.url).pathname;
      const body = requestBodySchema.parse(await request.json());
      requests.push({ path, authorization: request.headers.get('authorization'), body });

      if (path.endsWith('/embeddings')) return embeddings();
      if (body.stream) return streamedCompletion(body.stream_options?.include_usage === true);
      return completion(answer);
    },
  });

  return {
    baseUrl: `http://localhost:${server.port}/v1`,
    requests,
    stop: () => server.stop(true),
  };
}
