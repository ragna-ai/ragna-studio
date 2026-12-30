import { Hono } from 'hono';
import { StatusCodes } from 'http-status-codes';
import { BadRequestException, LinkedinNotConnectedException } from '../exceptions';
import { authMiddleware } from '../middlewares/authMiddleware';
import { singleUploadBodyLimit } from '../middlewares/bodyLimit';
import { workspaceGuard } from '../middlewares/workspaceGuard';
import {
  toSocialPostListResponse,
  toSocialPostMediaResponse,
  toSocialPostResponse,
} from '../responses/social-post.response';
import {
  attachSocialPostMedia,
  createSocialPostForUser,
  deleteSocialPost,
  getSocialPost,
  listSocialPosts,
  publishSocialPost,
  removeSocialPostMedia,
  updateSocialPostForUser,
  updateSocialPostMediaAltTextForUser,
} from '../services/social-post.service';
import {
  validCreateSocialPostBody,
  validPaginationQuery,
  validSocialPostIdParam,
  validSocialPostMediaParams,
  validUpdateSocialPostBody,
  validUpdateSocialPostMediaBody,
  validUploadSocialPostMediaForm,
} from '../validation';

export const socialPostController = new Hono()
  .basePath('/workspace/:workspaceId/social-post')
  .use(authMiddleware)
  .use(workspaceGuard)
  .get('/', validPaginationQuery, async (c) => {
    const workspace = c.get('workspace');
    const query = c.req.valid('query');

    const socialPostList = await listSocialPosts({
      workspaceId: workspace.id,
      page: query.page,
      limit: query.limit,
      sort: query.sort,
    });

    return c.json(toSocialPostListResponse(socialPostList));
  })
  /** Content may start empty; publish rejects empty content. */
  .post('/', validCreateSocialPostBody, async (c) => {
    const user = c.get('user');
    const workspace = c.get('workspace');
    const body = c.req.valid('json');

    const post = await createSocialPostForUser({
      workspaceId: workspace.id,
      userId: user.id,
      content: body.content,
    });

    return c.json(toSocialPostResponse(post), StatusCodes.CREATED);
  })
  .get('/:socialPostId', validSocialPostIdParam, async (c) => {
    const workspace = c.get('workspace');
    const param = c.req.valid('param');

    const post = await getSocialPost({
      workspaceId: workspace.id,
      socialPostId: param.socialPostId,
    });

    return c.json(toSocialPostResponse(post));
  })
  /** Drafts only. */
  .patch('/:socialPostId', validSocialPostIdParam, validUpdateSocialPostBody, async (c) => {
    const workspace = c.get('workspace');
    const param = c.req.valid('param');
    const body = c.req.valid('json');

    const post = await updateSocialPostForUser({
      workspaceId: workspace.id,
      socialPostId: param.socialPostId,
      content: body.content,
      expectedContentVersion: body.expectedContentVersion,
    });

    return c.json(toSocialPostResponse(post));
  })
  /** R2 objects don't cascade with the row. */
  .delete('/:socialPostId', validSocialPostIdParam, async (c) => {
    const workspace = c.get('workspace');
    const param = c.req.valid('param');

    await deleteSocialPost({ workspaceId: workspace.id, socialPostId: param.socialPostId });

    return c.body(null, StatusCodes.NO_CONTENT);
  })
  /** Drafts only, JPEG/PNG/GIF, 10 MB cap, 9 images per post. */
  .post(
    '/:socialPostId/media',
    singleUploadBodyLimit,
    validSocialPostIdParam,
    validUploadSocialPostMediaForm,
    async (c) => {
      const user = c.get('user');
      const workspace = c.get('workspace');
      const param = c.req.valid('param');
      const { altText } = c.req.valid('form');

      const body = await c.req.parseBody();
      const file = body.file;

      if (!(file instanceof File)) {
        throw new BadRequestException('A file is required');
      }

      const attachment = await attachSocialPostMedia({
        workspaceId: workspace.id,
        socialPostId: param.socialPostId,
        userId: user.id,
        file,
        altText,
      });

      return c.json(toSocialPostMediaResponse(attachment), StatusCodes.CREATED);
    },
  )
  .patch(
    '/:socialPostId/media/:mediaId',
    validSocialPostMediaParams,
    validUpdateSocialPostMediaBody,
    async (c) => {
      const workspace = c.get('workspace');
      const { socialPostId, mediaId } = c.req.valid('param');
      const { altText } = c.req.valid('json');

      const attachment = await updateSocialPostMediaAltTextForUser({
        workspaceId: workspace.id,
        socialPostId,
        mediaId,
        altText,
      });

      return c.json(toSocialPostMediaResponse(attachment));
    },
  )
  /** Only uploaded media loses its R2 object. */
  .delete('/:socialPostId/media/:mediaId', validSocialPostMediaParams, async (c) => {
    const workspace = c.get('workspace');
    const { socialPostId, mediaId } = c.req.valid('param');

    await removeSocialPostMedia({ workspaceId: workspace.id, socialPostId, mediaId });

    return c.body(null, StatusCodes.NO_CONTENT);
  })
  /** Also retries a failed post. */
  .post('/:socialPostId/publish', validSocialPostIdParam, async (c) => {
    const user = c.get('user');
    const workspace = c.get('workspace');
    const param = c.req.valid('param');

    const result = await publishSocialPost({
      workspaceId: workspace.id,
      socialPostId: param.socialPostId,
      userId: user.id,
    });

    if (result.linkedinNotConnected) throw new LinkedinNotConnectedException();

    return c.json(toSocialPostResponse(result.details));
  });
