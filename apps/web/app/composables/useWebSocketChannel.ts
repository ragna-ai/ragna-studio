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
  /** Called on every (re)subscribe; a defined result is sent as the frame payload. */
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
  // useBuffer=false: our own outgoingQueue is the single source of truth
  // for frames sent while disconnected, not useWebSocket's internal one.
  wsSend(JSON.stringify(frame), false);
}

/** Re-sends a `subscribe` for every channel that still has listeners. */
function resubscribeAll() {
  for (const channel of channelListeners.keys()) sendSubscribe(channel);
}

/** After repeated failures the cause may be an expired session. */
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
    // Malformed or non-JSON payload, ignore it silently. The heartbeat's
    // own `pong` reply never reaches here: useWebSocket recognizes it via
    // `responseMessage` below and swallows it before onMessage fires.
    return;
  }
  if (!isWebSocketFrame(parsed)) return;

  // Frames for a channel with no active listener are dropped silently.
  // Multi-tab chunk application is explicitly out of scope for phase 1.
  const listeners = channelListeners.get(parsed.channel);
  if (!listeners) return;
  for (const listener of listeners) listener(parsed);
}

// Module-level singleton: one socket for the whole app, shared across every
// caller of useWebSocketChannel(). `useWebSocket` is instantiated exactly
// once, right here at module scope, outside any component's effect scope —
// calling it inside a component would tie its `tryOnScopeDispose(close)` to
// that component and kill the app-wide socket on unmount.
//
// `immediate` and `autoConnect` are both off, so nothing here opens a
// connection yet. That matters because the URL getter below calls
// useRuntimeConfig(), which needs Nuxt's app context to resolve correctly;
// with `autoConnect` off, useWebSocket never eagerly reads the URL (it only
// would to set up its `watch(urlRef, open)`), so the getter isn't invoked
// until `connect()` calls `open()` on the first real `subscribe`/`send`,
// by which point the app has always finished bootstrapping.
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
    // Resubscribe frames must hit the wire before queued `message` frames,
    // or the server rejects the latter for lacking a granted channel.
    resubscribeAll();
    flushQueue();
  },
  onMessage: handleMessage,
});

function connect() {
  if (socketStatus.value === 'CLOSED') openSocket();
}

/** Skips the backoff wait when the browser says the connection is likely back. */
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

/**
 * One shared WebSocket connection for the whole app, multiplexed by channel.
 *
 * Connects lazily on first `subscribe`/`send` call, reconnects with
 * exponential backoff (heartbeats detect dead connections so the server side
 * stays accurate), re-subscribes every channel that still has listeners after a
 * reconnect, and queues outgoing frames while disconnected.
 */
export function useWebSocketChannel() {
  /** Subscribes to a channel; returns an unsubscribe function. */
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
      // If we're not connected yet, onConnected()'s resubscribeAll() will
      // pick this channel up once the socket opens.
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

  /** `'sent'` when written to an open socket, `'queued'` until the next connect. */
  function send(frame: WebSocketFrame): SendOutcome {
    return sendOrQueue(frame);
  }

  return { subscribe, send };
}
