import { config } from '@repo/config';
import {
  languageModelGenerateMock,
  languageModelStreamMock,
  resetProviderMocks,
  seedAuthenticatedUser,
  seedCreditAccount,
  seedTokenPricedAiModel,
  truncateAllTables,
} from '@repo/testing';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  jest,
  spyOn,
  test,
} from 'bun:test';
import * as z from 'zod';
import { app } from '../../src/app';
import { ConflictException } from '../../src/exceptions';
import { chatRunStore, startChatRun } from '../../src/services/chat-run.service';
import * as channelService from '../../src/services/channel.service';
import { websocket } from '../../src/ws/socket';

const SCRIPTED_REPLY = 'scripted model output';

const idSchema = z.object({ id: z.string() });
const frameSchema = z.strictObject({
  channel: z.string(),
  type: z.string(),
  chatRunId: z.string().optional(),
  seq: z.number().optional(),
  payload: z.unknown().optional(),
});
type Frame = z.infer<typeof frameSchema>;

const subscribedPayloadSchema = z.strictObject({
  chatRun: z.strictObject({ chatRunId: z.string(), status: z.string() }).nullable(),
});
const goneFrameSchema = frameSchema.extend({ payload: z.strictObject({ chatRunId: z.string() }) });
const errorFrameSchema = frameSchema.extend({ payload: z.looseObject({ status: z.number() }) });
const textChunkSchema = z.looseObject({ type: z.literal('text-delta'), delta: z.string() });
const titleChunkSchema = z.looseObject({ type: z.literal('data-chatTitle') });

type StreamResult = Awaited<ReturnType<typeof languageModelStreamMock>>;
type StreamPart = StreamResult['stream'] extends ReadableStream<infer Part> ? Part : never;

let server: ReturnType<typeof Bun.serve>;

beforeAll(() => {
  server = Bun.serve({
    port: 0,
    fetch: app.fetch,
    websocket: { ...websocket, publishToSelf: true },
  });
});

afterAll(async () => {
  await server.stop(true);
});

beforeEach(async () => {
  resetProviderMocks();
  await truncateAllTables();
});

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

async function seedChat(balanceMicroCredits = 5_000_000n) {
  const { userId, workspaceId, cookieHeader } = await seedAuthenticatedUser();
  const { aiModelId } = await seedTokenPricedAiModel();
  await seedCreditAccount({ userId, balanceMicroCredits });
  const { agent } = await postJson(
    `/workspace/${workspaceId}/agent`,
    cookieHeader,
    { name: 'Assistant', aiModelId, systemPrompt: 'Be helpful.' },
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

interface TestSocket {
  socket: WebSocket;
  frames: Frame[];
  send(frame: object): void;
  waitFor(predicate: (frame: Frame) => boolean): Promise<Frame>;
}

function openSocket(cookieHeader: string): Promise<TestSocket> {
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

function userMessage() {
  return {
    id: Bun.randomUUIDv7(),
    role: 'user' as const,
    parts: [{ type: 'text', text: 'Hello' }],
  };
}

function sendMessage(client: TestSocket, channel: string, chatRunId: string) {
  client.send({ channel, type: 'message', payload: { chatRunId, message: userMessage() } });
}

async function subscribe(client: TestSocket, channel: string, payload?: object) {
  client.send({ channel, type: 'subscribe', payload });
  await client.waitFor((frame) => frame.type === 'subscribed');
}

const isDone = (frame: Frame) => frame.type === 'done';
const isTextDelta = (frame: Frame) => textChunkSchema.safeParse(frame.payload).success;
const isChatTitle = (frame: Frame) => titleChunkSchema.safeParse(frame.payload).success;

function framesOfRun(client: TestSocket, chatRunId: string): Frame[] {
  return client.frames.filter((frame) => frame.chatRunId === chatRunId);
}

function seqsOf(frames: Frame[]): (number | undefined)[] {
  return frames.map((frame) => frame.seq);
}

function range(from: number, to: number): number[] {
  return Array.from({ length: to - from + 1 }, (_, index) => from + index);
}

/** A model stream that emits its first text delta, then waits for `release()` to finish. */
function holdModelStream(bigDelta = ''): { release(): void } {
  const { promise: released, resolve: release } = Promise.withResolvers<void>();
  const usage = {
    inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: 1, text: 1, reasoning: 0 },
  };
  const parts: StreamPart[] = [
    { type: 'stream-start', warnings: [] },
    { type: 'text-start', id: 'held' },
    { type: 'text-delta', id: 'held', delta: `first${bigDelta}` },
  ];
  const tail: StreamPart[] = [
    { type: 'text-delta', id: 'held', delta: ' second' },
    { type: 'text-end', id: 'held' },
    { type: 'finish', finishReason: { unified: 'stop', raw: undefined }, usage },
  ];
  languageModelStreamMock.mockImplementationOnce(() =>
    Promise.resolve({
      stream: new ReadableStream<StreamPart>({
        async start(controller) {
          parts.forEach((part) => controller.enqueue(part));
          await released;
          tail.forEach((part) => controller.enqueue(part));
          controller.close();
        },
      }),
    }),
  );
  return { release: () => release() };
}

const SLOW_STEP_MS = 300;

/** Keeps the run that is generating a new chat's title busy, so it settles late after an abort. */
function delayNextTitleGeneration(): void {
  const generate = languageModelGenerateMock.getMockImplementation();
  languageModelGenerateMock.mockImplementationOnce(async (options) => {
    await new Promise((resolve) => setTimeout(resolve, SLOW_STEP_MS));
    if (!generate) throw new Error('no default model generate');
    return generate(options);
  });
}

describe('chat run resume', () => {
  test('a reconnecting socket gets the frames it missed, with no gap and no duplicate', async () => {
    const { cookieHeader, channel } = await seedChat();
    const chatRunId = Bun.randomUUIDv7();
    const hold = holdModelStream();
    const first = await openSocket(cookieHeader);
    await subscribe(first, channel);
    sendMessage(first, channel, chatRunId);
    await first.waitFor(isTextDelta);
    const seenSeqs = seqsOf(framesOfRun(first, chatRunId));
    const lastSeq = Math.max(...seenSeqs.map((seq) => seq ?? -1));
    first.socket.close();

    const second = await openSocket(cookieHeader);
    await subscribe(second, channel, { chatRunId, lastSeq });
    hold.release();
    await second.waitFor(isDone);

    const replayed = seqsOf(framesOfRun(second, chatRunId));
    expect(replayed).toEqual(range(lastSeq + 1, lastSeq + replayed.length));
    expect([...seenSeqs, ...replayed]).toEqual(range(0, seenSeqs.length + replayed.length - 1));
    const text = framesOfRun(second, chatRunId)
      .map((frame) => textChunkSchema.safeParse(frame.payload))
      .flatMap((parsed) => (parsed.success ? [parsed.data.delta] : []))
      .join('');
    expect(text).toContain(' second');
    second.socket.close();
  });

  test('a finished run is replayed up to its done frame', async () => {
    const { cookieHeader, channel } = await seedChat();
    const chatRunId = Bun.randomUUIDv7();
    const first = await openSocket(cookieHeader);
    await subscribe(first, channel);
    sendMessage(first, channel, chatRunId);
    await first.waitFor(isDone);
    const liveFrames = framesOfRun(first, chatRunId);
    first.socket.close();

    const second = await openSocket(cookieHeader);
    second.send({ channel, type: 'subscribe', payload: { chatRunId, lastSeq: -1 } });
    await second.waitFor(isDone);

    const subscribed = await second.waitFor((frame) => frame.type === 'subscribed');
    expect(subscribedPayloadSchema.parse(subscribed.payload)).toEqual({
      chatRun: { chatRunId, status: 'done' },
    });
    expect(framesOfRun(second, chatRunId)).toEqual(liveFrames);
    expect(seqsOf(liveFrames)).toEqual(range(0, liveFrames.length - 1));
    expect(liveFrames.at(-1)?.type).toBe('done');
    second.socket.close();
  });

  test('a run error is published, stored and replayed', async () => {
    const { cookieHeader, channel } = await seedChat(0n);
    const chatRunId = Bun.randomUUIDv7();
    const first = await openSocket(cookieHeader);
    await subscribe(first, channel);
    sendMessage(first, channel, chatRunId);
    const liveError = await first.waitFor((frame) => frame.type === 'error');
    first.socket.close();

    const second = await openSocket(cookieHeader);
    second.send({ channel, type: 'subscribe', payload: { chatRunId, lastSeq: -1 } });
    const replayedError = await second.waitFor((frame) => frame.type === 'error');

    expect(replayedError).toEqual(liveError);
    expect(errorFrameSchema.parse(replayedError)).toMatchObject({ chatRunId, seq: 0 });
    second.socket.close();
  });

  test('an unknown chat run id gets a gone frame', async () => {
    const { cookieHeader, channel } = await seedChat();
    const chatRunId = Bun.randomUUIDv7();
    const client = await openSocket(cookieHeader);

    client.send({ channel, type: 'subscribe', payload: { chatRunId, lastSeq: -1 } });
    const gone = await client.waitFor((frame) => frame.type === 'gone');

    expect(goneFrameSchema.parse(gone)).toEqual({ channel, type: 'gone', payload: { chatRunId } });
    client.socket.close();
  });

  test('a run that holds the chat gives gone for another run id', async () => {
    const { cookieHeader, channel } = await seedChat();
    const first = await openSocket(cookieHeader);
    await subscribe(first, channel);
    sendMessage(first, channel, Bun.randomUUIDv7());
    await first.waitFor(isDone);

    const other = await openSocket(cookieHeader);
    other.send({
      channel,
      type: 'subscribe',
      payload: { chatRunId: Bun.randomUUIDv7(), lastSeq: -1 },
    });

    await other.waitFor((frame) => frame.type === 'gone');
    expect(other.frames.filter((frame) => frame.chatRunId !== undefined)).toEqual([]);
    first.socket.close();
    other.socket.close();
  });

  test('a run past the size cap is live but no longer resumable', async () => {
    const { cookieHeader, channel } = await seedChat();
    const chatRunId = Bun.randomUUIDv7();
    const hold = holdModelStream('x'.repeat(6 * 1024 * 1024));
    const first = await openSocket(cookieHeader);
    await subscribe(first, channel);
    sendMessage(first, channel, chatRunId);
    await first.waitFor(isTextDelta);
    hold.release();
    await first.waitFor(isDone);

    const second = await openSocket(cookieHeader);
    second.send({ channel, type: 'subscribe', payload: { chatRunId, lastSeq: -1 } });

    await second.waitFor((frame) => frame.type === 'gone');
    expect(framesOfRun(second, chatRunId)).toEqual([]);
    first.socket.close();
    second.socket.close();
  });

  test('subscribed reports the running run, and a full replay starts at seq 0', async () => {
    const { cookieHeader, channel } = await seedChat();
    const chatRunId = Bun.randomUUIDv7();
    const hold = holdModelStream();
    const first = await openSocket(cookieHeader);
    await subscribe(first, channel);
    sendMessage(first, channel, chatRunId);
    await first.waitFor(isTextDelta);
    await first.waitFor(isChatTitle);

    const second = await openSocket(cookieHeader);
    await subscribe(second, channel);
    const subscribed = await second.waitFor((frame) => frame.type === 'subscribed');
    expect(subscribedPayloadSchema.parse(subscribed.payload)).toEqual({
      chatRun: { chatRunId, status: 'running' },
    });
    expect(framesOfRun(second, chatRunId)).toEqual([]);

    const third = await openSocket(cookieHeader);
    await subscribe(third, channel, { chatRunId, lastSeq: -1 });
    expect(seqsOf(framesOfRun(third, chatRunId))[0]).toBe(0);
    hold.release();
    await third.waitFor(isDone);
    for (const client of [first, second, third]) client.socket.close();
  });

  test('a socket without access gets 403 and no replay', async () => {
    const owner = await seedChat();
    const chatRunId = Bun.randomUUIDv7();
    const ownerSocket = await openSocket(owner.cookieHeader);
    await subscribe(ownerSocket, owner.channel);
    sendMessage(ownerSocket, owner.channel, chatRunId);
    await ownerSocket.waitFor(isDone);
    const stranger = await seedAuthenticatedUser();
    const strangerSocket = await openSocket(stranger.cookieHeader);

    strangerSocket.send({
      channel: owner.channel,
      type: 'subscribe',
      payload: { chatRunId, lastSeq: -1 },
    });
    const error = await strangerSocket.waitFor((frame) => frame.type === 'error');
    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(errorFrameSchema.parse(error).payload.status).toBe(403);
    expect(strangerSocket.frames).toEqual([error]);
    ownerSocket.socket.close();
    strangerSocket.socket.close();
  });
});

describe('chat run races', () => {
  test('stop then send starts the new run without frames of the old one', async () => {
    const { cookieHeader, channel } = await seedChat();
    const oldRunId = Bun.randomUUIDv7();
    const newRunId = Bun.randomUUIDv7();
    holdModelStream();
    delayNextTitleGeneration();
    const client = await openSocket(cookieHeader);
    await subscribe(client, channel);
    sendMessage(client, channel, oldRunId);
    await client.waitFor(isTextDelta);

    client.send({ channel, type: 'abort', payload: { chatRunId: oldRunId } });
    sendMessage(client, channel, newRunId);
    await client.waitFor((frame) => isDone(frame) && frame.chatRunId === newRunId);

    expect(client.frames.filter((frame) => frame.type === 'error')).toEqual([]);
    const oldDone = client.frames.findIndex(
      (frame) => isDone(frame) && frame.chatRunId === oldRunId,
    );
    const firstNewFrame = client.frames.findIndex((frame) => frame.chatRunId === newRunId);
    expect(oldDone).toBeGreaterThanOrEqual(0);
    expect(oldDone).toBeLessThan(firstNewFrame);
    const newText = framesOfRun(client, newRunId)
      .map((frame) => textChunkSchema.safeParse(frame.payload))
      .flatMap((parsed) => (parsed.success ? [parsed.data.delta] : []))
      .join('');
    expect(newText).toBe(SCRIPTED_REPLY);
    client.socket.close();
  });

  test('an abort that arrives before its run produces no reply and no model call', async () => {
    const { cookieHeader, channel } = await seedChat();
    const chatRunId = Bun.randomUUIDv7();
    const client = await openSocket(cookieHeader);
    await subscribe(client, channel);

    client.send({ channel, type: 'abort', payload: { chatRunId } });
    sendMessage(client, channel, chatRunId);
    await client.waitFor(isDone);

    expect(framesOfRun(client, chatRunId).map((frame) => frame.type)).toEqual(['done']);
    expect(languageModelStreamMock).not.toHaveBeenCalled();
    client.socket.close();
  });

  test('a message right behind a subscribe on a fresh socket is not refused', async () => {
    const { cookieHeader, channel } = await seedChat();
    const chatRunId = Bun.randomUUIDv7();
    const client = await openSocket(cookieHeader);

    const slowAuthorization = spyOn(channelService, 'authorizeChannel').mockImplementation(
      async () => {
        await new Promise((resolve) => setTimeout(resolve, SLOW_STEP_MS));
        return true;
      },
    );

    client.send({ channel, type: 'subscribe' });
    sendMessage(client, channel, chatRunId);
    await client.waitFor(isDone);
    slowAuthorization.mockRestore();

    expect(client.frames.filter((frame) => frame.type === 'error')).toEqual([]);
    client.socket.close();
  });

  test('a chat run id that is already used gets a 409 error frame', async () => {
    const { cookieHeader, channel } = await seedChat();
    const chatRunId = Bun.randomUUIDv7();
    const client = await openSocket(cookieHeader);
    await subscribe(client, channel);
    sendMessage(client, channel, chatRunId);
    await client.waitFor(isDone);

    sendMessage(client, channel, chatRunId);
    const error = await client.waitFor((frame) => frame.type === 'error');

    expect(errorFrameSchema.parse(error)).toMatchObject({ payload: { status: 409 } });
    expect(error.chatRunId).toBeUndefined();
    client.socket.close();
  });
});

describe('starting a chat run', () => {
  test('waits for a run that is stopping, then starts the new one', async () => {
    const chatId = Bun.randomUUIDv7();
    const stopping = chatRunStore.start(chatId, Bun.randomUUIDv7());
    chatRunStore.requestAbort(chatId, stopping.chatRunId);

    const next = startChatRun(chatId, Bun.randomUUIDv7());
    chatRunStore.finish(stopping, 'aborted');

    expect((await next).status).toBe('running');
  });

  test('refuses while a run that nobody stopped is still running', async () => {
    const chatId = Bun.randomUUIDv7();
    chatRunStore.start(chatId, Bun.randomUUIDv7());

    const next = startChatRun(chatId, Bun.randomUUIDv7());

    await expect(next).rejects.toBeInstanceOf(ConflictException);
  });
});

describe('finished chat runs', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  test('stay available for two minutes, then are removed', () => {
    jest.useFakeTimers();
    const chatId = Bun.randomUUIDv7();
    const run = chatRunStore.start(chatId, Bun.randomUUIDv7());
    chatRunStore.finish(run, 'done');

    jest.advanceTimersByTime(2 * 60 * 1000 - 1);
    expect(chatRunStore.get(chatId)).toBe(run);

    jest.advanceTimersByTime(1);
    expect(chatRunStore.get(chatId)).toBeUndefined();
  });
});
