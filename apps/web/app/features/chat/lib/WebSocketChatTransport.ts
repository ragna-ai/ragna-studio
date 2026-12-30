import type { ChatTransport, UIMessage, UIMessageChunk } from 'ai';
import { z } from 'zod';
import {
  useWebSocketChannel,
  type WebSocketFrame,
} from '~/composables/useWebSocketChannel';
import { createPrimaryId } from '~/lib/utils';

interface ChatMessageFramePayload {
  message: UIMessage;
  chatRunId: string;
}

/** The payload sits on `data` like an ofetch body, so `parseProblem` reads both. */
export class ChatStreamError extends Error {
  readonly data: unknown;

  constructor(message: string, data?: unknown) {
    super(message);
    this.data = data;
  }
}

/** Protocol errors carry neither field. */
const runPositionSchema = z.object({
  chatRunId: z.string().optional(),
  seq: z.number().int().optional(),
});

const subscribedPayloadSchema = z.object({
  chatRun: z
    .object({
      chatRunId: z.string(),
      status: z.enum(['running', 'done', 'error', 'aborted']),
    })
    .nullable(),
});

const gonePayloadSchema = z.object({ chatRunId: z.string() });

type SendMessagesOptions = Parameters<
  ChatTransport<UIMessage>['sendMessages']
>[0];
type ReconnectToStreamOptions = Parameters<
  ChatTransport<UIMessage>['reconnectToStream']
>[0];

export interface WebSocketChatTransportOptions {
  onSubscribedChange?: (isSubscribed: boolean) => void;
  /** The server dropped the run or frames went missing: reload the saved messages. */
  onRunLost?: () => void;
  onNoRunToResume?: () => void;
}

interface ChatRunHandle {
  /** `null` when a resume check found no running run. */
  foundChatRunId: Promise<string | null>;
  stream: ReadableStream<UIMessageChunk>;
  /** Rejects when the run fails first. */
  acknowledged: Promise<void>;
  /** Later subscribes ask for a replay of the run. */
  markMessageSent: () => void;
  /** Also rejects `acknowledged` if still pending. */
  abort: () => void;
}

interface FollowChatRunOptions {
  channel: string;
  /** `null` finds the channel's running chat run first, to resume it. */
  chatRunId: string | null;
}

/** `useChat`'s chat id is unrelated to ours, hence `getChatId`. Sequence numbers let a reconnect resume. */
export class WebSocketChatTransport implements ChatTransport<UIMessage> {
  /** A resumed run is replayed from its first frame. */
  readonly resumeStreamIsReplay = true;

  constructor(
    private readonly getChatId: () => string | null,
    private readonly options: WebSocketChatTransportOptions = {},
  ) {}

  async sendMessages({
    messages,
    abortSignal,
  }: SendMessagesOptions): Promise<ReadableStream<UIMessageChunk>> {
    const chatId = this.getChatId();
    if (!chatId) {
      throw new Error(
        'WebSocketChatTransport: no chat id available to send messages',
      );
    }

    // The server rebuilds history itself, so only the newest message is sent.
    const message = messages.at(-1);
    if (!message) {
      throw new Error('WebSocketChatTransport: no message to send');
    }

    const channel = `chat:${chatId}`;
    const chatRunId = createPrimaryId();
    const { send } = useWebSocketChannel();
    const run = this.followChatRun({ channel, chatRunId });
    this.abortRunOnSignal(abortSignal, channel, chatRunId, run);

    // Wait for the subscribe ack, or the `message` frame is dropped for an unauthorized channel.
    await run.acknowledged;

    // A queued message goes out after the resubscribe, so it needs no replay.
    const outcome = send({
      channel,
      type: 'message',
      payload: { message, chatRunId } satisfies ChatMessageFramePayload,
    });
    if (outcome === 'sent') run.markMessageSent();

    return run.stream;
  }

  async reconnectToStream({
    abortSignal,
  }: ReconnectToStreamOptions): Promise<ReadableStream<UIMessageChunk> | null> {
    const chatId = this.getChatId();
    if (!chatId) return null;

    const channel = `chat:${chatId}`;
    const run = this.followChatRun({ channel, chatRunId: null });
    const chatRunId = await run.foundChatRunId;
    if (!chatRunId) {
      this.options.onNoRunToResume?.();
      return null;
    }

    this.abortRunOnSignal(abortSignal, channel, chatRunId, run);
    return run.stream;
  }

  private abortRunOnSignal(
    abortSignal: AbortSignal | undefined,
    channel: string,
    chatRunId: string,
    run: ChatRunHandle,
  ) {
    const { send } = useWebSocketChannel();
    const onAbort = () => {
      send({ channel, type: 'abort', payload: { chatRunId } });
      run.abort();
    };
    abortSignal?.addEventListener('abort', onAbort, { once: true });
    if (abortSignal?.aborted) onAbort();
  }

  /** Only ask to replay a run the server holds, else it answers `gone`. Without a `chatRunId`, subscribe once to learn it. */
  private followChatRun({
    channel,
    chatRunId: knownChatRunId,
  }: FollowChatRunOptions): ChatRunHandle {
    const { subscribe } = useWebSocketChannel();
    const { onSubscribedChange, onRunLost } = this.options;

    let streamController: ReadableStreamDefaultController<UIMessageChunk> | null =
      null;
    const stream = new ReadableStream<UIMessageChunk>({
      start(controller) {
        streamController = controller;
      },
      cancel: () => finish(),
    });

    let chatRunId = knownChatRunId;
    let phase: 'finding-run' | 'awaiting-replay' | 'live' = chatRunId
      ? 'live'
      : 'finding-run';
    let lastSeq = -1;
    let isRunKnown = false;
    // Guards against a `done` frame racing an in-flight `abort`.
    let finished = false;
    let settleAck: ((error?: Error) => void) | null = null;
    let unsubscribe: (() => void) | null = null;

    let settleFoundRun: (chatRunId: string | null) => void = () => {};
    const foundChatRunId = new Promise<string | null>((resolve) => {
      settleFoundRun = resolve;
    });
    if (chatRunId) settleFoundRun(chatRunId);

    const acknowledged = new Promise<void>((resolve, reject) => {
      settleAck = (error) => (error ? reject(error) : resolve());
    });
    // Resumed streams never await this, and their errors reach the stream.
    acknowledged.catch(() => {});

    function finish() {
      if (finished) return;
      finished = true;
      settleFoundRun(null);
      onSubscribedChange?.(false);
      unsubscribe?.();
    }

    function rejectAck(error: Error) {
      settleAck?.(error);
      settleAck = null;
    }

    function abort() {
      if (finished) return;
      rejectAck(new DOMException('Aborted', 'AbortError'));
      streamController?.close();
      finish();
    }

    function endAndReportLost() {
      rejectAck(new Error('WebSocketChatTransport: chat run lost'));
      streamController?.close();
      finish();
      onRunLost?.();
    }

    function applyRunFrame(frame: WebSocketFrame) {
      switch (frame.type) {
        case 'chunk':
          streamController?.enqueue(frame.payload as UIMessageChunk);
          break;
        case 'done':
          streamController?.close();
          finish();
          break;
        case 'error': {
          const error = new ChatStreamError(
            useNuxtApp().$i18n.t('chat.conversation.errors.generic'),
            frame.payload,
          );
          rejectAck(error);
          streamController?.error(error);
          finish();
          break;
        }
      }
    }

    function filterRunFrame(frame: WebSocketFrame) {
      const parsed = runPositionSchema.safeParse(frame);
      const position = parsed.success ? parsed.data : {};
      const isProtocolError =
        frame.type === 'error' && position.chatRunId === undefined;

      if (!isProtocolError && position.chatRunId !== chatRunId) return;

      if (position.seq !== undefined) {
        if (position.seq <= lastSeq) return;
        if (position.seq > lastSeq + 1) {
          endAndReportLost();
          return;
        }
        lastSeq = position.seq;
        isRunKnown = true;
      }
      applyRunFrame(frame);
    }

    function handleSubscribed(frame: WebSocketFrame) {
      if (phase === 'finding-run') {
        const payload = subscribedPayloadSchema.safeParse(frame.payload);
        const chatRun = payload.success ? payload.data.chatRun : null;
        if (chatRun?.status !== 'running') {
          finish();
          return;
        }
        chatRunId = chatRun.chatRunId;
        isRunKnown = true;
        phase = 'awaiting-replay';
        useWebSocketChannel().send({
          channel,
          type: 'subscribe',
          payload: { chatRunId, lastSeq },
        });
        onSubscribedChange?.(true);
        settleFoundRun(chatRunId);
        return;
      }
      phase = 'live';
      settleAck?.();
      settleAck = null;
    }

    function handleFrame(frame: WebSocketFrame) {
      if (finished) return;
      if (frame.type === 'subscribed') {
        handleSubscribed(frame);
        return;
      }
      if (phase === 'finding-run' && frame.type === 'error') {
        finish();
        return;
      }
      if (phase !== 'live') return;

      switch (frame.type) {
        case 'gone': {
          const gone = gonePayloadSchema.safeParse(frame.payload);
          if (gone.success && gone.data.chatRunId === chatRunId)
            endAndReportLost();
          break;
        }
        case 'chunk':
        case 'done':
        case 'error':
          filterRunFrame(frame);
          break;
      }
    }

    if (phase === 'live') onSubscribedChange?.(true);
    unsubscribe = subscribe(channel, handleFrame, {
      subscribePayload: () => (isRunKnown ? { chatRunId, lastSeq } : undefined),
    });

    function markMessageSent() {
      isRunKnown = true;
    }

    return { foundChatRunId, stream, acknowledged, markMessageSent, abort };
  }
}
