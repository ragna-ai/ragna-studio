import type { ServerWebSocket } from 'bun';
import type { BunWebSocketData } from '@hono/bun';
import { upgradeWebSocket, websocket } from '@hono/bun';

export type ChatServerWebSocket = ServerWebSocket<BunWebSocketData>;

// One import place for `@hono/bun`.
export { upgradeWebSocket, websocket };
