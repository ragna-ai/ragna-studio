import { config } from '@repo/config';
import {
  languageModelStreamMock,
  seedAuthenticatedUser,
  seedCreditAccount,
  seedGoogleDriveConnection,
  seedTokenPricedAiModel,
} from '@repo/testing';
import * as z from 'zod';
import { app } from '../../src/app';
import { websocket } from '../../src/ws/socket';

const idSchema = z.object({ id: z.string() });
const frameSchema = z.strictObject({
  channel: z.string(),
  type: z.string(),
  chatRunId: z.string().optional(),
  seq: z.number().optional(),
  payload: z.unknown().optional(),
});
export type Frame = z.infer<typeof frameSchema>;

const textChunkSchema = z.looseObject({ type: z.literal('text-delta'), delta: z.string() });

export type StreamResult = Awaited<ReturnType<typeof languageModelStreamMock>>;
export type StreamPart = StreamResult['stream'] extends ReadableStream<infer Part> ? Part : never;

export function startSocketServer(): ReturnType<typeof Bun.serve> {
  return Bun.serve({
    port: 0,
    fetch: app.fetch,
    websocket: { ...websocket, publishToSelf: true },
  });
}

async function postJson<T extends z.ZodType>(
  path: string,
  cookieHeader: string,
  body: object,
  schema: T,
): Promise<z.infer<T>> {
  const response = await app.request(path, {
    method: 'POST',
    headers: { cookie: cookieHeader, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return schema.parse(await response.json());
}

export interface SeededChat {
  userId: string;
  workspaceId: string;
  cookieHeader: string;
  chatId: string;
  channel: string;
}

export interface SeedChatOptions {
  /** Gives the agent read access to the fake Google Drive, so it has a tool that runs on its own. */
  withDriveReadTool?: boolean;
}

export async function seedChat(options: SeedChatOptions = {}): Promise<SeededChat> {
  const { userId, workspaceId, cookieHeader } = await seedAuthenticatedUser();
  const { aiModelId } = await seedTokenPricedAiModel();
  await seedCreditAccount({ userId, balanceMicroCredits: 5_000_000n });
  if (options.withDriveReadTool) await seedGoogleDriveConnection({ userId });
  const { agent } = await postJson(
    `/workspace/${workspaceId}/agent`,
    cookieHeader,
    {
      name: 'Assistant',
      aiModelId,
      systemPrompt: 'Be helpful.',
      toolGrants: options.withDriveReadTool ? [{ id: 'google-drive', access: 'read' }] : [],
    },
    z.object({ agent: idSchema }),
  );
  const { chat } = await postJson(
    `/workspace/${workspaceId}/chat`,
    cookieHeader,
    { agentId: agent.id },
    z.object({ chat: idSchema }),
  );
  return { userId, workspaceId, cookieHeader, chatId: chat.id, channel: `chat:${chat.id}` };
}

export interface TestSocket {
  socket: WebSocket;
  frames: Frame[];
  send(frame: object): void;
  waitFor(predicate: (frame: Frame) => boolean): Promise<Frame>;
}

export function openSocket(
  server: ReturnType<typeof Bun.serve>,
  cookieHeader: string,
): Promise<TestSocket> {
  const socket = new WebSocket(`ws://localhost:${server.port}/ws`, {
    headers: { cookie: cookieHeader, origin: config.appUrl },
  });
  const frames: Frame[] = [];
  socket.addEventListener('message', (event) =>
    frames.push(frameSchema.parse(JSON.parse(String(event.data)))),
  );
  const testSocket: TestSocket = {
    socket,
    frames,
    send: (frame) => socket.send(JSON.stringify(frame)),
    async waitFor(predicate) {
      const deadline = Date.now() + 5000;
      while (Date.now() < deadline) {
        const found = frames.find(predicate);
        if (found) return found;
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      throw new Error(`no matching frame, got ${JSON.stringify(frames)}`);
    },
  };
  return new Promise((resolve, reject) => {
    socket.addEventListener('open', () => resolve(testSocket));
    socket.addEventListener('error', () => reject(new Error('socket failed to open')));
  });
}

export async function subscribe(client: TestSocket, channel: string): Promise<void> {
  client.send({ channel, type: 'subscribe' });
  await client.waitFor((frame) => frame.type === 'subscribed');
}

export function sendMessage(
  client: TestSocket,
  channel: string,
  chatRunId: string,
  text = 'Hello',
): void {
  const message = {
    id: Bun.randomUUIDv7(),
    role: 'user' as const,
    parts: [{ type: 'text', text }],
  };
  client.send({ channel, type: 'message', payload: { chatRunId, message } });
}

export function sendAbort(client: TestSocket, channel: string, chatRunId: string): void {
  client.send({ channel, type: 'abort', payload: { chatRunId } });
}

export const isDone = (frame: Frame) => frame.type === 'done';
export const isTextDelta = (frame: Frame) => textChunkSchema.safeParse(frame.payload).success;

const USAGE = {
  inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1, text: 1, reasoning: 0 },
};

export interface StepUsage {
  inputTokens: number;
  outputTokens: number;
}

function usageOf(usage?: StepUsage) {
  if (!usage) return USAGE;
  return {
    inputTokens: {
      total: usage.inputTokens,
      noCache: usage.inputTokens,
      cacheRead: 0,
      cacheWrite: 0,
    },
    outputTokens: { total: usage.outputTokens, text: usage.outputTokens, reasoning: 0 },
  };
}

/** The next model call finishes at once with a tool call, reporting `usage`. */
export function scriptToolCallStep(toolName: string, input: object, usage: StepUsage): void {
  const parts: StreamPart[] = [
    { type: 'stream-start', warnings: [] },
    {
      type: 'tool-call',
      toolCallId: `call-${Bun.randomUUIDv7()}`,
      toolName,
      input: JSON.stringify(input),
    },
    {
      type: 'finish',
      finishReason: { unified: 'tool-calls', raw: undefined },
      usage: usageOf(usage),
    },
  ];
  languageModelStreamMock.mockImplementationOnce(() =>
    Promise.resolve({
      stream: new ReadableStream<StreamPart>({
        start(controller) {
          parts.forEach((part) => controller.enqueue(part));
          controller.close();
        },
      }),
    }),
  );
}

/** The next model call emits `parts`, then never finishes: the run stays open until it is stopped. */
export function scriptStalledStep(parts: StreamPart[]): void {
  languageModelStreamMock.mockImplementationOnce(() =>
    Promise.resolve({
      stream: new ReadableStream<StreamPart>({
        start(controller) {
          parts.forEach((part) => controller.enqueue(part));
        },
      }),
    }),
  );
}

export function textStart(id: string, delta: string): StreamPart[] {
  return [
    { type: 'stream-start', warnings: [] },
    { type: 'text-start', id },
    { type: 'text-delta', id, delta },
  ];
}
