import { Hono } from 'hono';
import { StatusCodes } from 'http-status-codes';
import { EmailDraftExistsException } from '../exceptions';
import { authMiddleware } from '../middlewares/authMiddleware';
import { emailSendBodyLimit } from '../middlewares/bodyLimit';
import {
  toEmailAccountResponse,
  toEmailAccountStatusResponse,
  toEmailAccountSyncResponse,
} from '../responses/email-account.response';
import {
  toEmailAutoDraftSenderListResponse,
  toEmailAutoDraftSenderResponse,
} from '../responses/email-auto-draft-sender.response';
import {
  toEmailCategoryListResponse,
  toEmailCategoryResponse,
} from '../responses/email-category.response';
import { toEmailDraftListResponse, toEmailDraftResponse } from '../responses/email-draft.response';
import {
  toEmailAttachmentListResponse,
  toEmailMessageResponse,
  toEmailThreadMessagesResponse,
  toSentEmailResponse,
} from '../responses/email-message.response';
import {
  toBulkTrashThreadsResponse,
  toEmailSearchResponse,
  toEmailThreadDetailResponse,
  toEmailThreadListResponse,
} from '../responses/email-thread.response';
import {
  ActiveDraftConflictError,
  addAutoDraftSenderForUser,
  bulkSetThreadsTrashedForUser,
  connectEmailAccount,
  createEmailCategoryForUser,
  createEmailDraftForUser,
  deleteEmailCategoryForUser,
  discardEmailDraftForUser,
  disconnectEmailAccount,
  downloadEmailAttachmentForUser,
  getEmailAccountStatus,
  getEmailDraftForUser,
  getEmailThreadDetailForUser,
  listAutoDraftSendersForUser,
  listEmailCategoriesForUser,
  listEmailDraftsForUser,
  listEmailMessageAttachmentsForUser,
  listEmailThreadsForUser,
  listPendingEmailDraftsForUser,
  removeAutoDraftSenderForUser,
  searchEmailForUser,
  sendEmailDraftForUser,
  sendEmailForUser,
  setMessageArchivedForUser,
  setMessageReadForUser,
  setMessageStarredForUser,
  setMessageTrashedForUser,
  setThreadArchivedForUser,
  setThreadReadForUser,
  setThreadStarredForUser,
  setThreadTrashedForUser,
  syncEmailAccountNowForUser,
  triggerEmailDraftForUser,
  updateEmailAccountSettingsForUser,
  updateEmailCategoryForUser,
  updateEmailDraftForUser,
} from '../services/email.service';
import { buildAttachmentContentDisposition } from '../utils/content-disposition';
import {
  validArchiveActionBody,
  validAutoDraftSenderIdParam,
  validBulkTrashThreadsBody,
  validConnectEmailAccountBody,
  validCreateAutoDraftSenderBody,
  validCreateEmailCategoryBody,
  validCreateEmailDraftBody,
  validEmailAttachmentParams,
  validEmailCategoryIdParam,
  validEmailDraftIdParam,
  validEmailDraftListQuery,
  validEmailMessageIdParam,
  validEmailSearchQuery,
  validEmailThreadIdParam,
  validEmailThreadListQuery,
  validReadActionBody,
  validSendEmailBody,
  validSendEmailDraftBody,
  validStarActionBody,
  validTrashActionBody,
  validTriggerEmailDraftBody,
  validUpdateEmailAccountSettingsBody,
  validUpdateEmailCategoryBody,
  validUpdateEmailDraftBody,
} from '../validation';

export const emailController = new Hono()
  .basePath('/email')
  .use(authMiddleware)
  .get('/account', async (c) => {
    const user = c.get('user');
    const accountStatus = await getEmailAccountStatus({ userId: user.id });
    return c.json(toEmailAccountStatusResponse(accountStatus));
  })
  .post('/account/connect', validConnectEmailAccountBody, async (c) => {
    const user = c.get('user');
    const { integrationId, connectionId } = c.req.valid('json');
    const account = await connectEmailAccount({ userId: user.id, integrationId, connectionId });
    return c.json(toEmailAccountResponse(account), StatusCodes.CREATED);
  })
  .post('/account/disconnect', async (c) => {
    const user = c.get('user');
    await disconnectEmailAccount({ userId: user.id });
    return c.body(null, StatusCodes.NO_CONTENT);
  })
  /** Dedupes against an in-flight cron sync. */
  .post('/account/sync', async (c) => {
    const user = c.get('user');
    const account = await syncEmailAccountNowForUser({ userId: user.id });
    return c.json(toEmailAccountSyncResponse(account), StatusCodes.ACCEPTED);
  })
  .patch('/account/settings', validUpdateEmailAccountSettingsBody, async (c) => {
    const user = c.get('user');
    const body = c.req.valid('json');

    const account = await updateEmailAccountSettingsForUser({
      userId: user.id,
      defaultAgentId: body.defaultAgentId,
    });

    return c.json(toEmailAccountResponse(account));
  })
  .get('/category', async (c) => {
    const user = c.get('user');
    const categories = await listEmailCategoriesForUser({ userId: user.id });
    return c.json(toEmailCategoryListResponse(categories));
  })
  .post('/category', validCreateEmailCategoryBody, async (c) => {
    const user = c.get('user');
    const body = c.req.valid('json');

    const category = await createEmailCategoryForUser({ userId: user.id, ...body });
    return c.json(toEmailCategoryResponse(category), StatusCodes.CREATED);
  })
  .patch(
    '/category/:categoryId',
    validEmailCategoryIdParam,
    validUpdateEmailCategoryBody,
    async (c) => {
      const user = c.get('user');
      const { categoryId } = c.req.valid('param');
      const body = c.req.valid('json');

      const category = await updateEmailCategoryForUser({ userId: user.id, categoryId, ...body });
      return c.json(toEmailCategoryResponse(category));
    },
  )
  .delete('/category/:categoryId', validEmailCategoryIdParam, async (c) => {
    const user = c.get('user');
    const { categoryId } = c.req.valid('param');

    await deleteEmailCategoryForUser({ userId: user.id, categoryId });
    return c.body(null, StatusCodes.NO_CONTENT);
  })
  .get('/auto-draft-sender', async (c) => {
    const user = c.get('user');
    const senders = await listAutoDraftSendersForUser({ userId: user.id });
    return c.json(toEmailAutoDraftSenderListResponse(senders));
  })
  .post('/auto-draft-sender', validCreateAutoDraftSenderBody, async (c) => {
    const user = c.get('user');
    const { senderEmail } = c.req.valid('json');

    const sender = await addAutoDraftSenderForUser({ userId: user.id, senderEmail });
    return c.json(toEmailAutoDraftSenderResponse(sender), StatusCodes.CREATED);
  })
  .delete('/auto-draft-sender/:senderId', validAutoDraftSenderIdParam, async (c) => {
    const user = c.get('user');
    const { senderId } = c.req.valid('param');

    await removeAutoDraftSenderForUser({ userId: user.id, senderId });
    return c.body(null, StatusCodes.NO_CONTENT);
  })
  // Registered before /thread/:threadId so "search" never matches as an id.
  .get('/search', validEmailSearchQuery, async (c) => {
    const user = c.get('user');
    const { q, pageToken } = c.req.valid('query');

    const searchPage = await searchEmailForUser({ userId: user.id, query: q, pageToken });
    return c.json(toEmailSearchResponse(searchPage));
  })
  // Static prefixes come before the dynamic sibling.
  /** Without `threadId`: every non-terminal draft on the account. */
  .get('/draft', validEmailDraftListQuery, async (c) => {
    const user = c.get('user');
    const { threadId } = c.req.valid('query');

    const drafts = await listEmailDraftsForUser({ userId: user.id, threadId });
    return c.json(toEmailDraftListResponse(drafts));
  })
  .get('/draft/pending', async (c) => {
    const user = c.get('user');
    const drafts = await listPendingEmailDraftsForUser({ userId: user.id });
    return c.json(toEmailDraftListResponse(drafts));
  })
  /** One active draft per thread: 409 returns the existing one in the same `{ draft }` envelope. */
  .post('/draft', validCreateEmailDraftBody, async (c) => {
    const user = c.get('user');
    const body = c.req.valid('json');

    try {
      const draft = await createEmailDraftForUser({ userId: user.id, ...body });
      return c.json(toEmailDraftResponse(draft), StatusCodes.CREATED);
    } catch (error) {
      if (error instanceof ActiveDraftConflictError) {
        throw new EmailDraftExistsException(error.draft);
      }
      throw error;
    }
  })
  .get('/draft/:draftId', validEmailDraftIdParam, async (c) => {
    const user = c.get('user');
    const { draftId } = c.req.valid('param');

    const draft = await getEmailDraftForUser({ userId: user.id, draftId });
    return c.json(toEmailDraftResponse(draft));
  })
  /** Only enqueues; the worker writes the draft. */
  .post('/draft/trigger', validTriggerEmailDraftBody, async (c) => {
    const user = c.get('user');
    const body = c.req.valid('json');

    await triggerEmailDraftForUser({ userId: user.id, ...body });
    return c.body(null, StatusCodes.ACCEPTED);
  })
  // `flush` pushes to the provider regardless of debounce.
  .patch('/draft/:draftId', validEmailDraftIdParam, validUpdateEmailDraftBody, async (c) => {
    const user = c.get('user');
    const { draftId } = c.req.valid('param');
    const body = c.req.valid('json');

    const draft = await updateEmailDraftForUser({ userId: user.id, draftId, ...body });
    return c.json(toEmailDraftResponse(draft));
  })
  .post('/draft/:draftId/discard', validEmailDraftIdParam, async (c) => {
    const user = c.get('user');
    const { draftId } = c.req.valid('param');

    const draft = await discardEmailDraftForUser({ userId: user.id, draftId });
    return c.json(toEmailDraftResponse(draft));
  })
  /** `content` persists the final edited markdown with the `sent` status. */
  .post(
    '/draft/:draftId/send',
    emailSendBodyLimit,
    validEmailDraftIdParam,
    validSendEmailDraftBody,
    async (c) => {
      const user = c.get('user');
      const { draftId } = c.req.valid('param');
      const body = c.req.valid('form');

      const sentEmail = await sendEmailDraftForUser({
        userId: user.id,
        draftId,
        to: body.to,
        cc: body.cc,
        bcc: body.bcc,
        subject: body.subject,
        html: body.html,
        text: body.text,
        content: body.content,
        mediaIds: body.mediaId,
        files: body.files,
      });

      return c.json(toSentEmailResponse(sentEmail), StatusCodes.CREATED);
    },
  )
  /** `files` are attached directly and never stored in R2. */
  .post('/send', emailSendBodyLimit, validSendEmailBody, async (c) => {
    const user = c.get('user');
    const body = c.req.valid('form');

    const sentEmail = await sendEmailForUser({
      userId: user.id,
      to: body.to,
      cc: body.cc,
      bcc: body.bcc,
      subject: body.subject,
      html: body.html,
      text: body.text,
      threadId: body.threadId,
      replyToMessageId: body.replyToMessageId,
      mediaIds: body.mediaId,
      files: body.files,
      draftId: body.draftId,
    });

    return c.json(toSentEmailResponse(sentEmail), StatusCodes.CREATED);
  })
  // Message actions
  .post(
    '/message/:messageId/archive',
    validEmailMessageIdParam,
    validArchiveActionBody,
    async (c) => {
      const user = c.get('user');
      const { messageId } = c.req.valid('param');
      const { archived } = c.req.valid('json');

      const message = await setMessageArchivedForUser({ userId: user.id, messageId, archived });
      return c.json(toEmailMessageResponse(message));
    },
  )
  .post('/message/:messageId/trash', validEmailMessageIdParam, validTrashActionBody, async (c) => {
    const user = c.get('user');
    const { messageId } = c.req.valid('param');
    const { trashed } = c.req.valid('json');

    const message = await setMessageTrashedForUser({ userId: user.id, messageId, trashed });
    return c.json(toEmailMessageResponse(message));
  })
  .post('/message/:messageId/star', validEmailMessageIdParam, validStarActionBody, async (c) => {
    const user = c.get('user');
    const { messageId } = c.req.valid('param');
    const { starred } = c.req.valid('json');

    const message = await setMessageStarredForUser({ userId: user.id, messageId, starred });
    return c.json(toEmailMessageResponse(message));
  })
  .post('/message/:messageId/read', validEmailMessageIdParam, validReadActionBody, async (c) => {
    const user = c.get('user');
    const { messageId } = c.req.valid('param');
    const { read } = c.req.valid('json');

    const message = await setMessageReadForUser({ userId: user.id, messageId, read });
    return c.json(toEmailMessageResponse(message));
  })
  .get('/message/:messageId/attachments', validEmailMessageIdParam, async (c) => {
    const user = c.get('user');
    const { messageId } = c.req.valid('param');

    const attachments = await listEmailMessageAttachmentsForUser({ userId: user.id, messageId });
    return c.json(toEmailAttachmentListResponse(attachments));
  })
  .get('/message/:messageId/attachment/:partId', validEmailAttachmentParams, async (c) => {
    const user = c.get('user');
    const { messageId, partId } = c.req.valid('param');

    const file = await downloadEmailAttachmentForUser({ userId: user.id, messageId, partId });

    return c.body(new Uint8Array(file.data), 200, {
      'Content-Type': file.mimeType,
      'Content-Disposition': buildAttachmentContentDisposition(file.filename),
    });
  })
  .get('/thread', validEmailThreadListQuery, async (c) => {
    const user = c.get('user');
    const query = c.req.valid('query');

    const threadPage = await listEmailThreadsForUser({ userId: user.id, ...query });
    return c.json(toEmailThreadListResponse(threadPage));
  })
  .get('/thread/:threadId', validEmailThreadIdParam, async (c) => {
    const user = c.get('user');
    const { threadId } = c.req.valid('param');

    const threadDetail = await getEmailThreadDetailForUser({ userId: user.id, threadId });
    return c.json(toEmailThreadDetailResponse(threadDetail));
  })
  /** Registered before the dynamic thread routes so "bulk" never matches as an id. */
  .post('/thread/bulk/trash', validBulkTrashThreadsBody, async (c) => {
    const user = c.get('user');
    const { threadIds } = c.req.valid('json');

    const trashResults = await bulkSetThreadsTrashedForUser({ userId: user.id, threadIds });
    return c.json(toBulkTrashThreadsResponse(trashResults));
  })
  .post('/thread/:threadId/archive', validEmailThreadIdParam, validArchiveActionBody, async (c) => {
    const user = c.get('user');
    const { threadId } = c.req.valid('param');
    const { archived } = c.req.valid('json');

    const messages = await setThreadArchivedForUser({ userId: user.id, threadId, archived });
    return c.json(toEmailThreadMessagesResponse(messages));
  })
  .post('/thread/:threadId/trash', validEmailThreadIdParam, validTrashActionBody, async (c) => {
    const user = c.get('user');
    const { threadId } = c.req.valid('param');
    const { trashed } = c.req.valid('json');

    const messages = await setThreadTrashedForUser({ userId: user.id, threadId, trashed });
    return c.json(toEmailThreadMessagesResponse(messages));
  })
  .post('/thread/:threadId/star', validEmailThreadIdParam, validStarActionBody, async (c) => {
    const user = c.get('user');
    const { threadId } = c.req.valid('param');
    const { starred } = c.req.valid('json');

    const messages = await setThreadStarredForUser({ userId: user.id, threadId, starred });
    return c.json(toEmailThreadMessagesResponse(messages));
  })
  .post('/thread/:threadId/read', validEmailThreadIdParam, validReadActionBody, async (c) => {
    const user = c.get('user');
    const { threadId } = c.req.valid('param');
    const { read } = c.req.valid('json');

    const messages = await setThreadReadForUser({ userId: user.id, threadId, read });
    return c.json(toEmailThreadMessagesResponse(messages));
  });
