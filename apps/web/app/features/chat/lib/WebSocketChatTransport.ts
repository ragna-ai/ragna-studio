import type { ChatTransport, UIMessage, UIMessageChunk } from 'ai';
import { z } from 'zod';
import { useWebSocketChannel } from '~/composables/useWebSocketChannel';
import type { WebSocketFrame } from '~/composables/useWebSocketChannel';
import { createPrimaryId } from '~/lib/utils';

interface ChatMessageFramePayload {
  message: UIMessage;
  chatRunId: string;
}

/**
 * Thrown for an `error` frame. The whole frame payload sits on `data`, the
 * same place ofetch puts a response body, so `parseProblem` reads both.
 */
export class ChatStreamError extends Error {
  readonly data: unknown;

  constructor(message: string, data?: unknown) {
    super(message);
    this.data = data;
  }
}

/** Where a frame sits in its chat run. Protocol errors carry neither field. */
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
  /** The server no longer holds the run, or frames went missing: reload the saved messages. */
  onRunLost?: () => void;
  /** A resume check found no running chat run for the chat. */
  onNoRunToResume?: () => void;
}

interface ChatRunHandle {
  /** The chat run id once known, `null` when a resume check found no running run. */
  foundChatRunId: Promise<string | null>;
  stream: ReadableStream<UIMessageChunk>;
  /** Settles on the server's `subscribed` frame. Rejects when the run fails first. */
  acknowledged: Promise<void>;
  /** The `message` frame is on the wire: later subscribes ask for a replay of the run. */
  markMessageSent: () => void;
  /** Ends the stream locally and rejects `acknowledged` when still pending. */
  abort: () => void;
}

interface FollowChatRunOptions {
  channel: string;
  /** `null` finds the running chat run of the channel first, to resume it. */
  chatRunId: string | null;
}

/**
 * `ChatTransport` that streams `useChat` over the shared WebSocket channel
 * `chat:<chatId>` instead of an HTTP POST.
 *
 * `useChat` passes its own internal chat-instance id into `sendMessages`
 * (a `generateId()` result, since `ChatConversation.vue` never passes an
 * explicit `id` to `useChat`) — that id is unrelated to the app's actual
 * chat id. This transport is constructed with a `getChatId` callback that
 * reads the real id from the component instead of trusting that field.
 *
 * Every reply is a chat run with its own id. Run frames carry a sequence
 * number, so a reconnect can resume from the last frame seen and frames of
 * other runs or already seen positions are dropped.
 */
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

    // The server rebuilds the rest of the conversation from its own
    // persisted history, so only the newest message needs to go over the
    // wire.
    const message = messages.at(-1);
    if (!message) {
      throw new Error('WebSocketChatTransport: no message to send');
    }

    const channel = `chat:${chatId}`;
    const chatRunId = createPrimaryId();
    const { send } = useWebSocketChannel();
    const run = this.followChatRun({ channel, chatRunId });
    this.abortRunOnSignal(abortSignal, channel, chatRunId, run);

    // Wait for the server to ack the subscribe before sending the message,
    // so the `message` frame is never dropped for an unauthorized/unknown
    // channel.
    await run.acknowledged;

    // A queued message is flushed after the resubscribe, so the run starts
    // after that subscribe and needs no replay.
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

  /**
   * Streams the frames of one chat run. A subscribe asks for a replay after
   * the last seen `seq` once the server holds the run (its `message` was
   * sent, or the run was found by a resume check): a replay request for a run
   * it has never seen is answered with `gone`.
   *
   * Without a `chatRunId` the first `subscribed` tells which run is running.
   * A second subscribe on the same channel then asks for the full replay, and
   * frames before its `subscribed` are ignored: the replay contains them.
   */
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
    // Guards against acting twice on the stream (e.g. a `done` frame racing
    // an in-flight `abort`) once either side has already terminated it.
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
