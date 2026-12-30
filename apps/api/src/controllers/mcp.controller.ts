import { Hono } from 'hono';
import { requireMcpEnabled } from '../middlewares/requireMcpEnabled';
import { handleMcpRequest } from '../services/mcp.service';

export const mcpController = new Hono()
  .basePath('/mcp')
  .use(requireMcpEnabled)
  /** Other methods 405 after auth, so unauthenticated requests still 401. */
  .on(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'], '/', (c) => handleMcpRequest(c.req.raw));
