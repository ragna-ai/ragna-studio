import { Hono } from 'hono';
import { StatusCodes } from 'http-status-codes';
import { authMiddleware } from '../middlewares/authMiddleware';
import { requireMcpEnabled } from '../middlewares/requireMcpEnabled';
import {
  toMcpConnectionListResponse,
  toMcpConnectionResponse,
  toMcpSettingsResponse,
} from '../responses/mcp-settings.response';
import {
  createMcpConnectionForUser,
  deleteMcpConnectionForUser,
  getMcpSettingsForUser,
  listMcpConnectionsForUser,
  updateMcpSettingsForUser,
} from '../services/mcp-settings.service';
import {
  validCreateMcpConnectionBody,
  validMcpConnectionIdParam,
  validMcpSettingsBody,
} from '../validation';

export const mcpSettingsController = new Hono()
  .basePath('/mcp-settings')
  .use(requireMcpEnabled)
  .use(authMiddleware)
  .get('/', async (c) => {
    const user = c.get('user');
    const settings = await getMcpSettingsForUser({ userId: user.id });
    return c.json(toMcpSettingsResponse(settings));
  })
  /** Disabling revokes every connection. */
  .put('/', validMcpSettingsBody, async (c) => {
    const user = c.get('user');
    const body = c.req.valid('json');
    const settings = await updateMcpSettingsForUser({
      userId: user.id,
      enabled: body.enabled,
      access: body.access,
    });
    return c.json(toMcpSettingsResponse(settings));
  })
  .get('/connections', async (c) => {
    const user = c.get('user');
    const connections = await listMcpConnectionsForUser({ userId: user.id });
    return c.json(toMcpConnectionListResponse(connections));
  })
  /** Called from the consent page on approve. */
  .post('/connections', validCreateMcpConnectionBody, async (c) => {
    const user = c.get('user');
    const body = c.req.valid('json');
    const connection = await createMcpConnectionForUser({
      userId: user.id,
      clientId: body.clientId,
      workspaceId: body.workspaceId,
    });
    return c.json(toMcpConnectionResponse(connection), StatusCodes.CREATED);
  })
  /** Also revokes the client's refresh tokens and consent. */
  .delete('/connections/:connectionId', validMcpConnectionIdParam, async (c) => {
    const user = c.get('user');
    const param = c.req.valid('param');
    await deleteMcpConnectionForUser({ userId: user.id, connectionId: param.connectionId });
    return c.body(null, StatusCodes.NO_CONTENT);
  });
