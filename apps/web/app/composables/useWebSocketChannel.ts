import { useEventListener, useIntervalFn, useWebSocket } from '@vueuse/core';
import {
  FAILED_ATTEMPTS_BEFORE_SESSION_CHECK,
  reconnectDelayMs,
} from '~/composables/websocket-reconnect';

export type WebSocketFrameType =
  | 'subscribe'
  | 'unsubscribe'
  | 'message'
  | 'abort'
  | 'subscribed'
  | 'chunk'
  | 'done'
  | 'error'
  | 'gone';

export interface WebSocketFrame<TPayload = unknown> {
  channel: string;
  type: WebSocketFrameType;
  payload?: TPayload;
}

type FrameListener = (frame: WebSocketFrame) => void;

export interface SubscribeOptions {
  /** A defined result is sent as the frame payload. */
  subscribePayload?: () => unknown;
}

const HEARTBEAT_INTERVAL_MS = 30_000;
const HEARTBEAT_PONG_TIMEOUT_MS = 10_000;

const channelListeners = new Map<string, Set<FrameListener>>();
const subscribePayloadByChannel = new Map<string, () => unknown>();
const outgoingQueue: WebSocketFrame[] = [];

function isWebSocketFrame(value: unknown): value is WebSocketFrame {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as WebSocketFrame).channel === 'string' &&
    typeof (value as WebSocketFrame).type === 'string'
  );
}

function getWebSocketUrl(): string {
  const { public: publicConfig } = useRuntimeConfig();
  const url = toWebSocketUrl(publicConfig.apiBaseUrl);
  url.pathname = `${url.pathname.replace(/\/$/, '')}/ws`;
  return url.toString();
}

function sendSubscribe(channel: string) {
  const payload = subscribePayloadByChannel.get(channel)?.();
  const frame: WebSocketFrame = { channel, type: 'subscribe', payload };
  // useBuffer=false: outgoingQueue is the only buffer while disconnected.
  wsSend(JSON.stringify(frame), false);
}

function resubscribeAll() {
  for (const channel of channelListeners.keys()) sendSubscribe(channel);
}

/** Repeated failures may mean the session expired. */
async function signOutWhenSessionIsGone() {
  const result = await getAuthSession();
  if (result.ok && !result.session) await navigateTo('/auth/login');
}

function nextReconnectDelayMs(attempt: number): number {
  if (attempt === FAILED_ATTEMPTS_BEFORE_SESSION_CHECK) {
    void signOutWhenSessionIsGone();
  }
  return reconnectDelayMs(attempt);
}

function flushQueue() {
  while (outgoingQueue.length > 0) {
    const frame = outgoingQueue.shift();
    if (frame) wsSend(JSON.stringify(frame), false);
  }
}

function handleMessage(_ws: WebSocket, event: MessageEvent) {
  let parsed: unknown;
  try {
    parsed = JSON.parse(event.data);
  } catch {
    return;
  }
  if (!isWebSocketFrame(parsed)) return;

  const listeners = channelListeners.get(parsed.channel);
  if (!listeners) return;
  for (const listener of listeners) listener(parsed);
}

// Module scope, or a component unmount would close the shared socket. The URL getter needs Nuxt context, so connect lazily.
const {
  status: socketStatus,
  send: wsSend,
  open: openSocket,
} = useWebSocket<string>(() => getWebSocketUrl(), {
  immediate: false,
  autoConnect: false,
  heartbeat: {
    message: 'ping',
    responseMessage: 'pong',
    scheduler: (cb) =>
      useIntervalFn(cb, HEARTBEAT_INTERVAL_MS, { immediate: false }),
    pongTimeout: HEARTBEAT_PONG_TIMEOUT_MS,
  },
  autoReconnect: {
    retries: -1,
    delay: nextReconnectDelayMs,
  },
  onConnected: () => {
    // Resubscribe before queued messages, or the server rejects them for lacking a granted channel.
    resubscribeAll();
    flushQueue();
  },
  onMessage: handleMessage,
});

function connect() {
  if (socketStatus.value === 'CLOSED') openSocket();
}

/** Skips the backoff wait when the connection is likely back. */
function reconnectNowIfNeeded() {
  if (channelListeners.size === 0 || socketStatus.value === 'OPEN') return;
  openSocket();
}

// The socket is a module singleton, so these listeners live for the page.
useEventListener('online', reconnectNowIfNeeded);
useEventListener(document, 'visibilitychange', () => {
  if (document.visibilityState === 'visible') reconnectNowIfNeeded();
});

export type SendOutcome = 'sent' | 'queued';

function sendOrQueue(frame: WebSocketFrame): SendOutcome {
  connect();
  if (socketStatus.value === 'OPEN') {
    wsSend(JSON.stringify(frame), false);
    return 'sent';
  }
  outgoingQueue.push(frame);
  return 'queued';
}

export function useWebSocketChannel() {
  function subscribe(
    channel: string,
    onFrame: FrameListener,
    options: SubscribeOptions = {},
  ): () => void {
    connect();

    let listeners = channelListeners.get(channel);
    if (!listeners) {
      listeners = new Set();
      channelListeners.set(channel, listeners);
      if (options.subscribePayload) {
        subscribePayloadByChannel.set(channel, options.subscribePayload);
      }
      // If not connected yet, resubscribeAll() picks this channel up.
      if (socketStatus.value === 'OPEN') sendSubscribe(channel);
    }
    listeners.add(onFrame);

    return () => {
      listeners.delete(onFrame);
      if (listeners.size === 0) {
        channelListeners.delete(channel);
        subscribePayloadByChannel.delete(channel);
        sendOrQueue({ channel, type: 'unsubscribe' });
      }
    };
  }

  function send(frame: WebSocketFrame): SendOutcome {
    return sendOrQueue(frame);
  }

  return { subscribe, send };
}
