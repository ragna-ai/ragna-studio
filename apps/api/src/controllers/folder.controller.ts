import { Hono } from 'hono';
import { StatusCodes } from 'http-status-codes';
import { authMiddleware } from '../middlewares/authMiddleware';
import { workspaceGuard } from '../middlewares/workspaceGuard';
import {
  toFolderDetailResponse,
  toFolderListResponse,
  toFolderResponse,
} from '../responses/folder.response';
import {
  createFolderForUser,
  deleteFolder,
  getFolder,
  listFolders,
  renameFolderForUser,
} from '../services/folder.service';
import { validCreateFolderBody, validFolderIdParam, validRenameFolderBody } from '../validation';

export const folderController = new Hono()
  .basePath('/workspace/:workspaceId/folder')
  .use(authMiddleware)
  .use(workspaceGuard)
  /** Not paginated: folders are a small collection. */
  .get('/', async (c) => {
    const workspace = c.get('workspace');

    const folders = await listFolders({ workspaceId: workspace.id });

    return c.json(toFolderListResponse(folders));
  })
  .get('/:folderId', validFolderIdParam, async (c) => {
    const workspace = c.get('workspace');
    const param = c.req.valid('param');

    const folder = await getFolder({
      workspaceId: workspace.id,
      folderId: param.folderId,
    });

    return c.json(toFolderDetailResponse(folder));
  })
  .post('/', validCreateFolderBody, async (c) => {
    const workspace = c.get('workspace');
    const body = c.req.valid('json');

    const folder = await createFolderForUser({
      workspaceId: workspace.id,
      name: body.name,
    });

    return c.json(toFolderResponse(folder), StatusCodes.CREATED);
  })
  .patch('/:folderId', validFolderIdParam, validRenameFolderBody, async (c) => {
    const workspace = c.get('workspace');
    const param = c.req.valid('param');
    const body = c.req.valid('json');

    const folder = await renameFolderForUser({
      workspaceId: workspace.id,
      folderId: param.folderId,
      name: body.name,
    });

    return c.json(toFolderResponse(folder));
  })
  /** Documents in this folder move to root. */
  .delete('/:folderId', validFolderIdParam, async (c) => {
    const workspace = c.get('workspace');
    const param = c.req.valid('param');

    await deleteFolder({
      workspaceId: workspace.id,
      folderId: param.folderId,
    });

    return c.body(null, StatusCodes.NO_CONTENT);
  });
