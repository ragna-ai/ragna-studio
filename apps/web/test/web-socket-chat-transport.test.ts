import type { UIMessage, UIMessageChunk } from 'ai';
import { beforeEach, describe, expect, it, vi } from 'vitest';

interface FakeFrame {
  channel: string;
  type: string;
  payload?: unknown;
  chatRunId?: string;
  seq?: number;
}

interface FakeSubscription {
  channel: string;
  onFrame: (frame: FakeFrame) => void;
  subscribePayload?: () => unknown;
  unsubscribe: ReturnType<typeof vi.fn>;
}

const subscriptions: FakeSubscription[] = [];
const sentFrames: FakeFrame[] = [];
let sendOutcome: 'sent' | 'queued' = 'sent';

vi.mock('~/composables/useWebSocketChannel', () => ({
  useWebSocketChannel: () => ({
    subscribe: (
      channel: string,
      onFrame: FakeSubscription['onFrame'],
      options?: { subscribePayload?: () => unknown },
    ) => {
      const unsubscribe = vi.fn();
      subscriptions.push({
        channel,
        onFrame,
        subscribePayload: options?.subscribePayload,
        unsubscribe,
      });
      return unsubscribe;
    },
    send: (frame: FakeFrame) => {
      sentFrames.push(frame);
      return sendOutcome;
    },
  }),
}));
vi.mock('~/lib/utils', () => ({ createPrimaryId: () => 'run-1' }));

const { WebSocketChatTransport } =
  await import('~/features/chat/lib/WebSocketChatTransport');

const CHANNEL = 'chat:chat-1';
const userMessage: UIMessage = {
  id: 'message-1',
  role: 'user',
  parts: [{ type: 'text', text: 'hello' }],
};

function textChunk(text: string): UIMessageChunk {
  return { type: 'text-delta', id: 'text-1', delta: text };
}

function runFrame(
  type: string,
  seq: number,
  extra: Partial<FakeFrame> = {},
): FakeFrame {
  return { channel: CHANNEL, type, chatRunId: 'run-1', seq, ...extra };
}

function chunkFrame(seq: number, chatRunId = 'run-1'): FakeFrame {
  return runFrame('chunk', seq, { chatRunId, payload: textChunk(`c${seq}`) });
}

function latest(): FakeSubscription {
  const subscription = subscriptions.at(-1);
  if (!subscription) throw new Error('no subscription');
  return subscription;
}

function acknowledge(chatRun: unknown = null) {
  latest().onFrame({
    channel: CHANNEL,
    type: 'subscribed',
    payload: { chatRun },
  });
}

async function readAll(
  stream: ReadableStream<UIMessageChunk>,
): Promise<UIMessageChunk[]> {
  const chunks: UIMessageChunk[] = [];
  for await (const chunk of stream) chunks.push(chunk);
  return chunks;
}

async function startRun(onRunLost = vi.fn()) {
  const transport = new WebSocketChatTransport(() => 'chat-1', { onRunLost });
  const pending = transport.sendMessages({
    messages: [userMessage],
    abortSignal: undefined,
  } as Parameters<typeof transport.sendMessages>[0]);
  acknowledge();
  const stream = await pending;
  return { stream, onRunLost, subscription: latest() };
}

beforeEach(() => {
  subscriptions.length = 0;
  sentFrames.length = 0;
  sendOutcome = 'sent';
  vi.stubGlobal('useNuxtApp', () => ({ $i18n: { t: (key: string) => key } }));
});

describe('sendMessages', () => {
  it('sends the message with the chat run id after the subscribe was acknowledged', async () => {
    const { subscription } = await startRun();

    expect(subscription.channel).toBe(CHANNEL);
    expect(sentFrames).toEqual([
      {
        channel: CHANNEL,
        type: 'message',
        payload: { message: userMessage, chatRunId: 'run-1' },
      },
    ]);
  });

  it('asks for a full replay on resubscribe once the message went onto an open socket', async () => {
    const { subscription } = await startRun();

    expect(subscription.subscribePayload?.()).toEqual({
      chatRunId: 'run-1',
      lastSeq: -1,
    });
  });

  it('subscribes without a payload while the message is still queued', async () => {
    sendOutcome = 'queued';
    const { subscription } = await startRun();

    expect(subscription.subscribePayload?.()).toBeUndefined();
  });

  it('moves the replay position forward with each frame of the run', async () => {
    const { subscription } = await startRun();

    subscription.onFrame(chunkFrame(0));
    subscription.onFrame(chunkFrame(1));

    expect(subscription.subscribePayload?.()).toEqual({
      chatRunId: 'run-1',
      lastSeq: 1,
    });
  });

  it('drops frames of another run and frames at or below the last seq', async () => {
    const { stream, subscription } = await startRun();

    subscription.onFrame(chunkFrame(0));
    subscription.onFrame(chunkFrame(0));
    subscription.onFrame(chunkFrame(1, 'run-0'));
    subscription.onFrame(chunkFrame(1));
    subscription.onFrame(runFrame('done', 2, { chatRunId: 'run-0' }));
    subscription.onFrame(runFrame('done', 2));

    expect(await readAll(stream)).toEqual([textChunk('c0'), textChunk('c1')]);
  });

  it('ends the stream and reports a lost run on a gap', async () => {
    const { stream, onRunLost, subscription } = await startRun();

    subscription.onFrame(chunkFrame(0));
    subscription.onFrame(chunkFrame(2));

    expect(await readAll(stream)).toEqual([textChunk('c0')]);
    expect(onRunLost).toHaveBeenCalledTimes(1);
    expect(subscription.unsubscribe).toHaveBeenCalled();
  });

  it('ends the stream and reports a lost run on gone for its run', async () => {
    const { stream, onRunLost, subscription } = await startRun();

    subscription.onFrame({
      channel: CHANNEL,
      type: 'gone',
      payload: { chatRunId: 'run-1' },
    });

    expect(await readAll(stream)).toEqual([]);
    expect(onRunLost).toHaveBeenCalledTimes(1);
  });

  it('ignores gone for another run', async () => {
    const { onRunLost, subscription } = await startRun();

    subscription.onFrame({
      channel: CHANNEL,
      type: 'gone',
      payload: { chatRunId: 'run-0' },
    });

    expect(onRunLost).not.toHaveBeenCalled();
  });

  it('errors the stream on an error frame of its run', async () => {
    const { stream, subscription } = await startRun();

    subscription.onFrame(runFrame('error', 0, { payload: { title: 'boom' } }));

    await expect(readAll(stream)).rejects.toMatchObject({
      data: { title: 'boom' },
    });
  });

  it('sends abort with the chat run id when the signal aborts', async () => {
    const transport = new WebSocketChatTransport(() => 'chat-1');
    const controller = new AbortController();
    const pending = transport.sendMessages({
      messages: [userMessage],
      abortSignal: controller.signal,
    } as Parameters<typeof transport.sendMessages>[0]);
    acknowledge();
    await pending;

    controller.abort();

    expect(sentFrames.at(-1)).toEqual({
      channel: CHANNEL,
      type: 'abort',
      payload: { chatRunId: 'run-1' },
    });
  });
});

describe('reconnectToStream', () => {
  const options = { chatId: 'ignored' } as Parameters<
    InstanceType<typeof WebSocketChatTransport>['reconnectToStream']
  >[0];

  it('asks for a full replay on the same channel when a chat run is running', async () => {
    const transport = new WebSocketChatTransport(() => 'chat-1');
    const pending = transport.reconnectToStream(options);

    acknowledge({ chatRunId: 'run-9', status: 'running' });
    const stream = await pending;

    expect(stream).not.toBeNull();
    expect(subscriptions).toHaveLength(1);
    expect(subscriptions[0]?.unsubscribe).not.toHaveBeenCalled();
    expect(sentFrames).toEqual([
      {
        channel: CHANNEL,
        type: 'subscribe',
        payload: { chatRunId: 'run-9', lastSeq: -1 },
      },
    ]);
    expect(latest().subscribePayload?.()).toEqual({
      chatRunId: 'run-9',
      lastSeq: -1,
    });
  });

  it('ignores live frames between the two acks and applies the replay in order', async () => {
    const transport = new WebSocketChatTransport(() => 'chat-1');
    const pending = transport.reconnectToStream(options);
    acknowledge({ chatRunId: 'run-9', status: 'running' });
    const stream = await pending;
    const subscription = latest();
    const frame = (seq: number): FakeFrame => ({
      ...chunkFrame(seq, 'run-9'),
      payload: textChunk(`c${seq}`),
    });

    subscription.onFrame(frame(7));
    acknowledge({ chatRunId: 'run-9', status: 'running' });
    subscription.onFrame(frame(0));
    subscription.onFrame(frame(1));
    subscription.onFrame(frame(1));
    subscription.onFrame(runFrame('done', 2, { chatRunId: 'run-9' }));

    expect(await readAll(stream ?? new ReadableStream())).toEqual([
      textChunk('c0'),
      textChunk('c1'),
    ]);
  });

  it.each(['done', 'error', 'aborted'])(
    'returns null and reports no run to resume for a %s run',
    async (status) => {
      const onNoRunToResume = vi.fn();
      const transport = new WebSocketChatTransport(() => 'chat-1', {
        onNoRunToResume,
      });
      const pending = transport.reconnectToStream(options);

      acknowledge({ chatRunId: 'run-9', status });

      expect(await pending).toBeNull();
      expect(onNoRunToResume).toHaveBeenCalledTimes(1);
      expect(subscriptions).toHaveLength(1);
      expect(subscriptions[0]?.unsubscribe).toHaveBeenCalled();
      expect(sentFrames).toEqual([]);
    },
  );

  it('returns null when the chat has no run', async () => {
    const transport = new WebSocketChatTransport(() => 'chat-1');
    const pending = transport.reconnectToStream(options);

    acknowledge(null);

    expect(await pending).toBeNull();
  });

  it('returns null without subscribing when the chat has no id yet', async () => {
    const transport = new WebSocketChatTransport(() => null);

    expect(await transport.reconnectToStream(options)).toBeNull();
    expect(subscriptions).toHaveLength(0);
  });
});
