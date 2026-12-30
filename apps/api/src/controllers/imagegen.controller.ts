import { Hono } from 'hono';
import { StatusCodes } from 'http-status-codes';
import { BadRequestException } from '../exceptions';
import { authMiddleware } from '../middlewares/authMiddleware';
import { singleUploadBodyLimit } from '../middlewares/bodyLimit';
import { workspaceGuard } from '../middlewares/workspaceGuard';
import {
  toGenImageListResponse,
  toRequestedGenImageListResponse,
} from '../responses/gen-image.response';
import { toUploadedImageInputResponse } from '../responses/media.response';
import {
  deleteGenImage,
  generateImagesForWorkspace,
  listGenImages,
  uploadGenImageReference,
} from '../services/imagegen.service';
import {
  validGenerateImagesBody,
  validGenImageIdParam,
  validGenImageListQuery,
} from '../validation';

export const genImageController = new Hono()
  .basePath('/workspace/:workspaceId/gen-image')
  .use(authMiddleware)
  .use(workspaceGuard)
  .get('/', validGenImageListQuery, async (c) => {
    const workspace = c.get('workspace');
    const query = c.req.valid('query');

    const genImageList = await listGenImages({
      workspaceId: workspace.id,
      page: query.page,
      limit: query.limit,
      sort: query.sort,
    });

    return c.json(toGenImageListResponse(genImageList));
  })
  .post('/', validGenerateImagesBody, async (c) => {
    const user = c.get('user');
    const workspace = c.get('workspace');
    const body = c.req.valid('json');

    const genImages = await generateImagesForWorkspace({
      userId: user.id,
      workspaceId: workspace.id,
      input: body,
    });

    return c.json(toRequestedGenImageListResponse(genImages), StatusCodes.CREATED);
  })
  /** PNG/JPEG/WEBP only, 10 MB cap. */
  .post('/reference-upload', singleUploadBodyLimit, async (c) => {
    const workspace = c.get('workspace');

    const body = await c.req.parseBody();
    const file = body.file;

    if (!(file instanceof File)) {
      throw new BadRequestException('A file is required');
    }

    const referenceImage = await uploadGenImageReference({ workspaceId: workspace.id, file });

    return c.json(toUploadedImageInputResponse(referenceImage), StatusCodes.CREATED);
  })
  .delete('/:genImageId', validGenImageIdParam, async (c) => {
    const workspace = c.get('workspace');
    const param = c.req.valid('param');

    await deleteGenImage({ workspaceId: workspace.id, genImageId: param.genImageId });

    return c.body(null, StatusCodes.NO_CONTENT);
  });
