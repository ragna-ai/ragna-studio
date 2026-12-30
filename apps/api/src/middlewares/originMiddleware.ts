import { createMiddleware } from 'hono/factory';
import { ForbiddenException } from '../exceptions';
import { allowedOrigins } from '../utils/allowed-origins';

/** CORS doesn't cover WS handshakes, so check Origin to stop cross-site WebSocket hijacking. */
export const requireAllowedOrigin = createMiddleware(async (c, next) => {
  const origin = c.req.header('origin');

  if (!origin || !allowedOrigins.includes(origin)) {
    throw new ForbiddenException('Origin not allowed');
  }

  await next();
});
