import { Hono } from 'hono';
import { StatusCodes } from 'http-status-codes';
import { authMiddleware } from '../middlewares/authMiddleware';
import { multiUploadBodyLimit } from '../middlewares/bodyLimit';
import { workspaceGuard } from '../middlewares/workspaceGuard';
import { toChatAttachmentListResponse } from '../responses/chat-attachment.response';
import {
  toChatDetailResponse,
  toChatListResponse,
  toChatResponse,
  toChatSearchResponse,
} from '../responses/chat.response';
import {
  branchChatForWorkspace,
  createChatForWorkspace,
  deleteChatForWorkspace,
  getChatForWorkspace,
  listChatsForWorkspace,
  renameChatForWorkspace,
  searchChatsForWorkspace,
} from '../services/chat.service';
import { removeChatAttachment, uploadChatAttachments } from '../services/media.service';
import {
  validBranchChatBody,
  validChatAttachmentParams,
  validChatIdParam,
  validChatSearchQuery,
  validCreateChatBody,
  validPaginationQuery,
  validUpdateChatTitleBody,
} from '../validation';

export const chatController = new Hono()
  .basePath('/workspace/:workspaceId/chat')
  .use(authMiddleware)
  .use(workspaceGuard)
  .get('/', validPaginationQuery, async (c) => {
    const user = c.get('user');
    const workspace = c.get('workspace');
    const query = c.req.valid('query');

    const chatList = await listChatsForWorkspace({
      userId: user.id,
      workspaceId: workspace.id,
      page: query.page,
      limit: query.limit,
      sort: query.sort,
    });

    return c.json(toChatListResponse(chatList));
  })
  .post('/', validCreateChatBody, async (c) => {
    const user = c.get('user');
    const workspace = c.get('workspace');
    const body = c.req.valid('json');

    const chat = await createChatForWorkspace({
      workspaceId: workspace.id,
      userId: user.id,
      agentId: body.agentId,
    });

    return c.json(toChatResponse(chat), StatusCodes.CREATED);
  })
  /** Must be registered before `/:chatId`, else "search" matches as an id. */
  .get('/search', validChatSearchQuery, async (c) => {
    const user = c.get('user');
    const workspace = c.get('workspace');
    const query = c.req.valid('query');

    const search = await searchChatsForWorkspace({
      userId: user.id,
      workspaceId: workspace.id,
      q: query.q,
      page: query.page,
      limit: query.limit,
      snippetsPerChat: query.snippetsPerChat,
      caseSensitive: query.caseSensitive,
    });

    return c.json(toChatSearchResponse(search));
  })
  .get('/:chatId', validChatIdParam, async (c) => {
    const user = c.get('user');
    const workspace = c.get('workspace');
    const param = c.req.valid('param');

    const chat = await getChatForWorkspace({
      userId: user.id,
      workspaceId: workspace.id,
      chatId: param.chatId,
    });

    return c.json(toChatDetailResponse(chat));
  })
  .patch('/:chatId', validChatIdParam, validUpdateChatTitleBody, async (c) => {
    const user = c.get('user');
    const workspace = c.get('workspace');
    const param = c.req.valid('param');
    const body = c.req.valid('json');

    const chat = await renameChatForWorkspace({
      userId: user.id,
      workspaceId: workspace.id,
      chatId: param.chatId,
      title: body.title,
    });

    return c.json(toChatResponse(chat));
  })
  /** The source chat is untouched. */
  .post('/:chatId/branch', validChatIdParam, validBranchChatBody, async (c) => {
    const user = c.get('user');
    const workspace = c.get('workspace');
    const param = c.req.valid('param');
    const body = c.req.valid('json');

    const chat = await branchChatForWorkspace({
      userId: user.id,
      workspaceId: workspace.id,
      chatId: param.chatId,
      messageId: body.messageId,
    });

    return c.json(toChatResponse(chat), StatusCodes.CREATED);
  })
  .delete('/:chatId', validChatIdParam, async (c) => {
    const user = c.get('user');
    const workspace = c.get('workspace');
    const param = c.req.valid('param');

    await deleteChatForWorkspace({
      userId: user.id,
      workspaceId: workspace.id,
      chatId: param.chatId,
    });

    return c.body(null, StatusCodes.NO_CONTENT);
  })
  .post('/:chatId/attachments', multiUploadBodyLimit, validChatIdParam, async (c) => {
    const user = c.get('user');
    const workspace = c.get('workspace');
    const param = c.req.valid('param');

    const body = await c.req.parseBody({ all: true });
    const filesField = body.files;
    const files = Array.isArray(filesField) ? filesField : filesField ? [filesField] : [];
    const uploadedFiles = files.filter((file): file is File => file instanceof File);

    const attachments = await uploadChatAttachments({
      userId: user.id,
      workspaceId: workspace.id,
      chatId: param.chatId,
      files: uploadedFiles,
    });

    return c.json(toChatAttachmentListResponse(workspace.id, attachments), StatusCodes.CREATED);
  })
  .delete('/:chatId/attachments/:attachmentId', validChatAttachmentParams, async (c) => {
    const user = c.get('user');
    const workspace = c.get('workspace');
    const param = c.req.valid('param');

    await removeChatAttachment({
      userId: user.id,
      workspaceId: workspace.id,
      chatId: param.chatId,
      attachmentId: param.attachmentId,
    });

    return c.body(null, StatusCodes.NO_CONTENT);
  });
// Message streaming runs over the WS `chat:<chatId>` channel.
