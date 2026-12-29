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
  /**
   * [GET] /workspace/:workspaceId/social-post
   * Lists the workspace's posts with their media, paginated.
   */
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
  /**
   * [POST] /workspace/:workspaceId/social-post
   * Creates a new draft from the web editor. Content may start empty: the
   * user fills it in on the upsert page. Publish rejects empty content.
   */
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
  /**
   * [GET] /workspace/:workspaceId/social-post/:socialPostId
   */
  .get('/:socialPostId', validSocialPostIdParam, async (c) => {
    const workspace = c.get('workspace');
    const param = c.req.valid('param');

    const post = await getSocialPost({
      workspaceId: workspace.id,
      socialPostId: param.socialPostId,
    });

    return c.json(toSocialPostResponse(post));
  })
  /**
   * [PATCH] /workspace/:workspaceId/social-post/:socialPostId
   * Edits a draft's content. Only drafts can be edited. With
   * `expectedContentVersion`, an outdated save answers 409 edit-conflict.
   */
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
  /**
   * [DELETE] /workspace/:workspaceId/social-post/:socialPostId
   * Cleans up any uploaded media objects in R2 before the row (and its
   * media rows, via cascade) is deleted.
   */
  .delete('/:socialPostId', validSocialPostIdParam, async (c) => {
    const workspace = c.get('workspace');
    const param = c.req.valid('param');

    await deleteSocialPost({ workspaceId: workspace.id, socialPostId: param.socialPostId });

    return c.body(null, StatusCodes.NO_CONTENT);
  })
  /**
   * [POST] /workspace/:workspaceId/social-post/:socialPostId/media
   * Attaches an image to a draft. Multipart upload: a `file` field plus an
   * optional `altText` field. Drafts only, JPEG/PNG/GIF only, 10 MB cap, and
   * at most 9 images per post (enforced in the service).
   */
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
  /**
   * [PATCH] /workspace/:workspaceId/social-post/:socialPostId/media/:mediaId
   * Updates an attached image's alt text. Drafts only.
   */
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
  /**
   * [DELETE] /workspace/:workspaceId/social-post/:socialPostId/media/:mediaId
   * Removes the media row and, for uploaded (not agent-attached) media, its
   * R2 object too.
   */
  .delete('/:socialPostId/media/:mediaId', validSocialPostMediaParams, async (c) => {
    const workspace = c.get('workspace');
    const { socialPostId, mediaId } = c.req.valid('param');

    await removeSocialPostMedia({ workspaceId: workspace.id, socialPostId, mediaId });

    return c.body(null, StatusCodes.NO_CONTENT);
  })
  /**
   * [POST] /workspace/:workspaceId/social-post/:socialPostId/publish
   * Publishes a draft (or retries a failed post) to LinkedIn.
   */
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
