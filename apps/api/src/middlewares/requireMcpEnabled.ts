import { config } from '@repo/config';
import { createMiddleware } from 'hono/factory';
import { NotFoundException } from '../exceptions';

/** Kill switch: the routes don't exist when MCP is off. */
export const requireMcpEnabled = createMiddleware(async (c, next) => {
  if (!config.mcpEnabled) {
    throw new NotFoundException();
  }
  await next();
});
