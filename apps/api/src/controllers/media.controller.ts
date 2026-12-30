import { Hono } from 'hono';
import { authMiddleware } from '../middlewares/authMiddleware';
import { workspaceGuard } from '../middlewares/workspaceGuard';
import { toMediaListResponse } from '../responses/media.response';
import { downloadMedia, listMediaForWorkspace } from '../services/media.service';
import { buildAttachmentContentDisposition } from '../utils/content-disposition';
import { validMediaIdParam } from '../validation';

export const mediaController = new Hono()
  .basePath('/workspace/:workspaceId/media')
  .use(authMiddleware)
  .use(workspaceGuard)
  .get('/', async (c) => {
    const user = c.get('user');
    const workspace = c.get('workspace');
    const media = await listMediaForWorkspace({ userId: user.id, workspaceId: workspace.id });
    return c.json(toMediaListResponse(media));
  })
  /** Only images have a public URL; other kinds are only reachable here. */
  .get('/:mediaId/download', validMediaIdParam, async (c) => {
    const user = c.get('user');
    const workspace = c.get('workspace');
    const param = c.req.valid('param');

    const file = await downloadMedia({
      userId: user.id,
      workspaceId: workspace.id,
      mediaId: param.mediaId,
    });

    return c.body(new Uint8Array(file.bytes), 200, {
      'Content-Type': file.contentType,
      'Content-Disposition': buildAttachmentContentDisposition(file.filename),
    });
  });
