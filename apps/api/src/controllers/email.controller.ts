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
  // --- Account ------------------------------------------------------
  /**
   * [GET] /email/account
   */
  .get('/account', async (c) => {
    const user = c.get('user');
    const accountStatus = await getEmailAccountStatus({ userId: user.id });
    return c.json(toEmailAccountStatusResponse(accountStatus));
  })
  /**
   * [POST] /email/account/connect
   */
  .post('/account/connect', validConnectEmailAccountBody, async (c) => {
    const user = c.get('user');
    const { integrationId, connectionId } = c.req.valid('json');
    const account = await connectEmailAccount({ userId: user.id, integrationId, connectionId });
    return c.json(toEmailAccountResponse(account), StatusCodes.CREATED);
  })
  /**
   * [POST] /email/account/disconnect
   */
  .post('/account/disconnect', async (c) => {
    const user = c.get('user');
    await disconnectEmailAccount({ userId: user.id });
    return c.body(null, StatusCodes.NO_CONTENT);
  })
  /**
   * [POST] /email/account/sync
   * Manual "Sync now". Enqueues, dedupes against an in-flight cron sync,
   * and returns the account's current syncState so the client can show
   * "already syncing" right away.
   */
  .post('/account/sync', async (c) => {
    const user = c.get('user');
    const account = await syncEmailAccountNowForUser({ userId: user.id });
    return c.json(toEmailAccountSyncResponse(account), StatusCodes.ACCEPTED);
  })
  /**
   * [PATCH] /email/account/settings
   */
  .patch('/account/settings', validUpdateEmailAccountSettingsBody, async (c) => {
    const user = c.get('user');
    const body = c.req.valid('json');

    const account = await updateEmailAccountSettingsForUser({
      userId: user.id,
      defaultAgentId: body.defaultAgentId,
    });

    return c.json(toEmailAccountResponse(account));
  })
  // --- Categories -----------------------------------------------------
  /**
   * [GET] /email/category
   */
  .get('/category', async (c) => {
    const user = c.get('user');
    const categories = await listEmailCategoriesForUser({ userId: user.id });
    return c.json(toEmailCategoryListResponse(categories));
  })
  /**
   * [POST] /email/category
   */
  .post('/category', validCreateEmailCategoryBody, async (c) => {
    const user = c.get('user');
    const body = c.req.valid('json');

    const category = await createEmailCategoryForUser({ userId: user.id, ...body });
    return c.json(toEmailCategoryResponse(category), StatusCodes.CREATED);
  })
  /**
   * [PATCH] /email/category/:categoryId
   */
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
  /**
   * [DELETE] /email/category/:categoryId
   */
  .delete('/category/:categoryId', validEmailCategoryIdParam, async (c) => {
    const user = c.get('user');
    const { categoryId } = c.req.valid('param');

    await deleteEmailCategoryForUser({ userId: user.id, categoryId });
    return c.body(null, StatusCodes.NO_CONTENT);
  })
  // --- Auto-draft senders -----------------------------------------------
  /**
   * [GET] /email/auto-draft-sender
   */
  .get('/auto-draft-sender', async (c) => {
    const user = c.get('user');
    const senders = await listAutoDraftSendersForUser({ userId: user.id });
    return c.json(toEmailAutoDraftSenderListResponse(senders));
  })
  /**
   * [POST] /email/auto-draft-sender
   */
  .post('/auto-draft-sender', validCreateAutoDraftSenderBody, async (c) => {
    const user = c.get('user');
    const { senderEmail } = c.req.valid('json');

    const sender = await addAutoDraftSenderForUser({ userId: user.id, senderEmail });
    return c.json(toEmailAutoDraftSenderResponse(sender), StatusCodes.CREATED);
  })
  /**
   * [DELETE] /email/auto-draft-sender/:senderId
   */
  .delete('/auto-draft-sender/:senderId', validAutoDraftSenderIdParam, async (c) => {
    const user = c.get('user');
    const { senderId } = c.req.valid('param');

    await removeAutoDraftSenderForUser({ userId: user.id, senderId });
    return c.body(null, StatusCodes.NO_CONTENT);
  })
  // --- Search (before /thread/:threadId so "search" never matches as an id) --
  /**
   * [GET] /email/search
   */
  .get('/search', validEmailSearchQuery, async (c) => {
    const user = c.get('user');
    const { q, pageToken } = c.req.valid('query');

    const searchPage = await searchEmailForUser({ userId: user.id, query: q, pageToken });
    return c.json(toEmailSearchResponse(searchPage));
  })
  // --- Drafts (static prefixes before /thread/:threadId's dynamic sibling) --
  /**
   * [GET] /email/draft?threadId=...
   * `threadId` absent -> every non-terminal draft on the account (the
   * Drafts folder).
   */
  .get('/draft', validEmailDraftListQuery, async (c) => {
    const user = c.get('user');
    const { threadId } = c.req.valid('query');

    const drafts = await listEmailDraftsForUser({ userId: user.id, threadId });
    return c.json(toEmailDraftListResponse(drafts));
  })
  /**
   * [GET] /email/draft/pending
   */
  .get('/draft/pending', async (c) => {
    const user = c.get('user');
    const drafts = await listPendingEmailDraftsForUser({ userId: user.id });
    return c.json(toEmailDraftListResponse(drafts));
  })
  /**
   * [POST] /email/draft
   * Creates the local row for one of the four compose entry points:
   * `{ kind, threadId?, replyToMessageId? }`. 409s with the same `{ draft }`
   * envelope a successful create returns - the existing non-terminal draft
   * on the thread - instead of opening a second one
   * (one-active-draft-per-thread), so the client can focus it and read its
   * `kind` to decide whether to offer a replace.
   */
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
  /**
   * [GET] /email/draft/:draftId
   */
  .get('/draft/:draftId', validEmailDraftIdParam, async (c) => {
    const user = c.get('user');
    const { draftId } = c.req.valid('param');

    const draft = await getEmailDraftForUser({ userId: user.id, draftId });
    return c.json(toEmailDraftResponse(draft));
  })
  /**
   * [POST] /email/draft/trigger
   * Manual "Draft with AI". Enqueues and acknowledges; the worker writes
   * the draft row.
   */
  .post('/draft/trigger', validTriggerEmailDraftBody, async (c) => {
    const user = c.get('user');
    const body = c.req.valid('json');

    await triggerEmailDraftForUser({ userId: user.id, ...body });
    return c.body(null, StatusCodes.ACCEPTED);
  })
  // [PATCH] /email/draft/:draftId, the autosave endpoint. `flush` forces a push to the provider regardless of debounce.
  .patch('/draft/:draftId', validEmailDraftIdParam, validUpdateEmailDraftBody, async (c) => {
    const user = c.get('user');
    const { draftId } = c.req.valid('param');
    const body = c.req.valid('json');

    const draft = await updateEmailDraftForUser({ userId: user.id, draftId, ...body });
    return c.json(toEmailDraftResponse(draft));
  })
  /**
   * [POST] /email/draft/:draftId/discard
   */
  .post('/draft/:draftId/discard', validEmailDraftIdParam, async (c) => {
    const user = c.get('user');
    const { draftId } = c.req.valid('param');

    const draft = await discardEmailDraftForUser({ userId: user.id, draftId });
    return c.json(toEmailDraftResponse(draft));
  })
  /**
   * [POST] /email/draft/:draftId/send
   * Same multipart shape as /email/send (minus threading, which comes from
   * the draft itself): to/cc/bcc, subject, html/text, mediaId[], files[],
   * plus an optional `content` (the final edited markdown, if the user
   * changed the draft in the editor before sending) persisted onto the
   * draft row alongside the `sent` status update.
   */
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
  // --- Compose / send -----------------------------------------------------
  /**
   * [POST] /email/send
   * Multipart request: `to`/`cc`/`bcc` (repeated address fields), `subject`,
   * `html`/`text`, `threadId`+`replyToMessageId` for a reply, `mediaId`
   * (repeated, existing media-library picks), `files` (repeated, fresh
   * uploads attached directly without ever touching R2).
   */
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
  // --- Message actions ------------------------------------------------
  /**
   * [POST] /email/message/:messageId/archive
   */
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
  /**
   * [POST] /email/message/:messageId/trash
   */
  .post('/message/:messageId/trash', validEmailMessageIdParam, validTrashActionBody, async (c) => {
    const user = c.get('user');
    const { messageId } = c.req.valid('param');
    const { trashed } = c.req.valid('json');

    const message = await setMessageTrashedForUser({ userId: user.id, messageId, trashed });
    return c.json(toEmailMessageResponse(message));
  })
  /**
   * [POST] /email/message/:messageId/star
   */
  .post('/message/:messageId/star', validEmailMessageIdParam, validStarActionBody, async (c) => {
    const user = c.get('user');
    const { messageId } = c.req.valid('param');
    const { starred } = c.req.valid('json');

    const message = await setMessageStarredForUser({ userId: user.id, messageId, starred });
    return c.json(toEmailMessageResponse(message));
  })
  /**
   * [POST] /email/message/:messageId/read
   */
  .post('/message/:messageId/read', validEmailMessageIdParam, validReadActionBody, async (c) => {
    const user = c.get('user');
    const { messageId } = c.req.valid('param');
    const { read } = c.req.valid('json');

    const message = await setMessageReadForUser({ userId: user.id, messageId, read });
    return c.json(toEmailMessageResponse(message));
  })
  // --- Attachments ------------------------------------------------------
  /**
   * [GET] /email/message/:messageId/attachments
   * Lists attachment metadata (never persisted, resolved live).
   */
  .get('/message/:messageId/attachments', validEmailMessageIdParam, async (c) => {
    const user = c.get('user');
    const { messageId } = c.req.valid('param');

    const attachments = await listEmailMessageAttachmentsForUser({ userId: user.id, messageId });
    return c.json(toEmailAttachmentListResponse(attachments));
  })
  // [GET] /email/message/:messageId/attachment/:partId
  .get('/message/:messageId/attachment/:partId', validEmailAttachmentParams, async (c) => {
    const user = c.get('user');
    const { messageId, partId } = c.req.valid('param');

    const file = await downloadEmailAttachmentForUser({ userId: user.id, messageId, partId });

    return c.body(new Uint8Array(file.data), 200, {
      'Content-Type': file.mimeType,
      'Content-Disposition': buildAttachmentContentDisposition(file.filename),
    });
  })
  // --- Threads ----------------------------------------------------------
  /**
   * [GET] /email/thread
   */
  .get('/thread', validEmailThreadListQuery, async (c) => {
    const user = c.get('user');
    const query = c.req.valid('query');

    const threadPage = await listEmailThreadsForUser({ userId: user.id, ...query });
    return c.json(toEmailThreadListResponse(threadPage));
  })
  /**
   * [GET] /email/thread/:threadId
   */
  .get('/thread/:threadId', validEmailThreadIdParam, async (c) => {
    const user = c.get('user');
    const { threadId } = c.req.valid('param');

    const threadDetail = await getEmailThreadDetailForUser({ userId: user.id, threadId });
    return c.json(toEmailThreadDetailResponse(threadDetail));
  })
  /**
   * [POST] /email/thread/bulk/trash
   * Mass-trash: trashes up to
   * 50 threads in one request, tolerant of individual failures. Registered
   * before /thread/:threadId's dynamic siblings so "bulk" is never matched
   * as a thread id (the literal "trash" suffix would otherwise collide with
   * /thread/:threadId/trash below).
   */
  .post('/thread/bulk/trash', validBulkTrashThreadsBody, async (c) => {
    const user = c.get('user');
    const { threadIds } = c.req.valid('json');

    const trashResults = await bulkSetThreadsTrashedForUser({ userId: user.id, threadIds });
    return c.json(toBulkTrashThreadsResponse(trashResults));
  })
  /**
   * [POST] /email/thread/:threadId/archive - loops the thread's message ids.
   */
  .post('/thread/:threadId/archive', validEmailThreadIdParam, validArchiveActionBody, async (c) => {
    const user = c.get('user');
    const { threadId } = c.req.valid('param');
    const { archived } = c.req.valid('json');

    const messages = await setThreadArchivedForUser({ userId: user.id, threadId, archived });
    return c.json(toEmailThreadMessagesResponse(messages));
  })
  /**
   * [POST] /email/thread/:threadId/trash - loops the thread's message ids.
   */
  .post('/thread/:threadId/trash', validEmailThreadIdParam, validTrashActionBody, async (c) => {
    const user = c.get('user');
    const { threadId } = c.req.valid('param');
    const { trashed } = c.req.valid('json');

    const messages = await setThreadTrashedForUser({ userId: user.id, threadId, trashed });
    return c.json(toEmailThreadMessagesResponse(messages));
  })
  /**
   * [POST] /email/thread/:threadId/star - loops the thread's message ids.
   */
  .post('/thread/:threadId/star', validEmailThreadIdParam, validStarActionBody, async (c) => {
    const user = c.get('user');
    const { threadId } = c.req.valid('param');
    const { starred } = c.req.valid('json');

    const messages = await setThreadStarredForUser({ userId: user.id, threadId, starred });
    return c.json(toEmailThreadMessagesResponse(messages));
  })
  /**
   * [POST] /email/thread/:threadId/read - loops the thread's message ids.
   */
  .post('/thread/:threadId/read', validEmailThreadIdParam, validReadActionBody, async (c) => {
    const user = c.get('user');
    const { threadId } = c.req.valid('param');
    const { read } = c.req.valid('json');

    const messages = await setThreadReadForUser({ userId: user.id, threadId, read });
    return c.json(toEmailThreadMessagesResponse(messages));
  });
