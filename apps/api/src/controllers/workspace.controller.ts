import { Hono } from 'hono';
import { StatusCodes } from 'http-status-codes';
import { authMiddleware } from '../middlewares/authMiddleware';
import { toWorkspaceListResponse, toWorkspaceResponse } from '../responses/workspace.response';
import {
  createWorkspaceForUser,
  deleteWorkspaceForUser,
  listWorkspacesForUser,
  renameWorkspaceForUser,
} from '../services/workspace.service';
import {
  validCreateWorkspaceBody,
  validRenameWorkspaceBody,
  validWorkspaceIdParam,
} from '../validation';

export const workspaceController = new Hono()
  .basePath('/workspace')
  .use(authMiddleware)
  .get('/', async (c) => {
    const user = c.get('user');

    const workspaces = await listWorkspacesForUser({ userId: user.id });

    return c.json(toWorkspaceListResponse(workspaces));
  })
  /** The caller becomes its manager. */
  .post('/', validCreateWorkspaceBody, async (c) => {
    const user = c.get('user');
    const body = c.req.valid('json');

    const workspace = await createWorkspaceForUser({
      userId: user.id,
      name: body.name,
      visibility: body.visibility,
      memberUserIds: body.memberUserIds,
    });

    return c.json(toWorkspaceResponse(workspace), StatusCodes.CREATED);
  })
  /** Workspace managers only. */
  .patch('/:workspaceId', validWorkspaceIdParam, validRenameWorkspaceBody, async (c) => {
    const user = c.get('user');
    const param = c.req.valid('param');
    const body = c.req.valid('json');

    const workspace = await renameWorkspaceForUser({
      userId: user.id,
      workspaceId: param.workspaceId,
      name: body.name,
    });

    return c.json(toWorkspaceResponse(workspace));
  })
  /** Workspace managers only. Personal workspaces: 400. */
  .delete('/:workspaceId', validWorkspaceIdParam, async (c) => {
    const user = c.get('user');
    const param = c.req.valid('param');

    await deleteWorkspaceForUser({ userId: user.id, workspaceId: param.workspaceId });

    return c.body(null, StatusCodes.NO_CONTENT);
  });
