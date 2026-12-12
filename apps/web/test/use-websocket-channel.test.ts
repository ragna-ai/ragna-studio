import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ref } from 'vue';

type SocketStatus = 'CONNECTING' | 'OPEN' | 'CLOSED';

interface FakeSocketOptions {
  onConnected: () => void;
  autoReconnect: { delay: (attempt: number) => number };
}

const socket = {
  status: ref<SocketStatus>('CLOSED'),
  send: vi.fn(),
  open: vi.fn(),
  options: null as FakeSocketOptions | null,
};
const eventHandlers = new Map<string, () => void>();
const getAuthSession = vi.fn();
const navigateTo = vi.fn();

vi.mock('@vueuse/core', () => ({
  useWebSocket: (_url: unknown, options: FakeSocketOptions) => {
    socket.options = options;
    return { status: socket.status, send: socket.send, open: socket.open };
  },
  useIntervalFn: vi.fn(),
  useEventListener: (...args: unknown[]) => {
    const [event, handler] = args.filter(
      (arg): arg is string | (() => void) =>
        typeof arg === 'string' || typeof arg === 'function',
    );
    if (typeof event === 'string' && typeof handler === 'function') {
      eventHandlers.set(event, handler);
    }
  },
}));

async function loadChannel() {
  vi.resetModules();
  vi.stubGlobal('getAuthSession', getAuthSession);
  vi.stubGlobal('navigateTo', navigateTo);
  vi.stubGlobal('document', { visibilityState: 'visible' });
  const module = await import('~/composables/useWebSocketChannel');
  return module.useWebSocketChannel();
}

function sentFrames(): Array<Record<string, unknown>> {
  return socket.send.mock.calls.map(([json]) => JSON.parse(String(json)));
}

function connect() {
  socket.status.value = 'OPEN';
  socket.options?.onConnected();
}

beforeEach(() => {
  socket.status.value = 'CLOSED';
  socket.send.mockClear();
  socket.open.mockClear();
  eventHandlers.clear();
  getAuthSession.mockReset();
  navigateTo.mockReset();
});

describe('useWebSocketChannel', () => {
  it('asks for the subscribe payload again on every resubscribe', async () => {
    const channel = await loadChannel();
    let lastSeq = -1;
    channel.subscribe('chat:1', vi.fn(), {
      subscribePayload: () => ({ chatRunId: 'run-1', lastSeq }),
    });

    connect();
    lastSeq = 4;
    connect();

    expect(sentFrames()).toEqual([
      {
        channel: 'chat:1',
        type: 'subscribe',
        payload: { chatRunId: 'run-1', lastSeq: -1 },
      },
      {
        channel: 'chat:1',
        type: 'subscribe',
        payload: { chatRunId: 'run-1', lastSeq: 4 },
      },
    ]);
  });

  it('sends no payload when none is given or the callback returns undefined', async () => {
    const channel = await loadChannel();
    channel.subscribe('chat:1', vi.fn(), {
      subscribePayload: () => undefined,
    });
    channel.subscribe('chat:2', vi.fn());

    connect();

    expect(sentFrames()).toEqual([
      { channel: 'chat:1', type: 'subscribe' },
      { channel: 'chat:2', type: 'subscribe' },
    ]);
  });

  it('reconnects at once when the browser comes online', async () => {
    const channel = await loadChannel();
    channel.subscribe('chat:1', vi.fn());
    socket.open.mockClear();

    eventHandlers.get('online')?.();

    expect(socket.open).toHaveBeenCalledTimes(1);
  });

  it('reconnects at once when the page becomes visible again', async () => {
    const channel = await loadChannel();
    channel.subscribe('chat:1', vi.fn());
    socket.open.mockClear();

    vi.stubGlobal('document', { visibilityState: 'hidden' });
    eventHandlers.get('visibilitychange')?.();
    expect(socket.open).not.toHaveBeenCalled();

    vi.stubGlobal('document', { visibilityState: 'visible' });
    eventHandlers.get('visibilitychange')?.();
    expect(socket.open).toHaveBeenCalledTimes(1);
  });

  it('does not reconnect when the socket is open', async () => {
    const channel = await loadChannel();
    channel.subscribe('chat:1', vi.fn());
    connect();
    socket.open.mockClear();

    eventHandlers.get('online')?.();

    expect(socket.open).not.toHaveBeenCalled();
  });

  it('checks the session after the third failed attempt and signs out when it is gone', async () => {
    getAuthSession.mockResolvedValue({ ok: true, session: null });
    await loadChannel();
    const { delay } = socket.options!.autoReconnect;

    delay(1);
    delay(2);
    expect(getAuthSession).not.toHaveBeenCalled();
    delay(3);
    await vi.waitFor(() =>
      expect(navigateTo).toHaveBeenCalledWith('/auth/login'),
    );
    expect(getAuthSession).toHaveBeenCalledTimes(1);
  });

  it('keeps reconnecting when the session check fails or finds a session', async () => {
    getAuthSession.mockResolvedValueOnce({ ok: false });
    getAuthSession.mockResolvedValueOnce({ ok: true, session: {} });
    await loadChannel();
    const { delay } = socket.options!.autoReconnect;

    delay(3);
    delay(3);
    await vi.waitFor(() => expect(getAuthSession).toHaveBeenCalledTimes(2));

    expect(navigateTo).not.toHaveBeenCalled();
  });
});
