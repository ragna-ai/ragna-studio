import type {
  Agent,
  EmailAccount,
  EmailAccountSyncState,
  EmailAutoDraftSender,
  EmailCategory,
  EmailDraft,
  EmailDraftAttachment,
  EmailDraftKind,
  EmailDraftStatus,
  EmailMessage,
  EmailMessageFolder,
  EmailParticipant,
  EmailThreadWithMessages,
  Media,
  NewEmailDraft,
  NewEmailMessageBody,
} from '@repo/database';
import {
  addEmailAutoDraftSender,
  createEmailAccount,
  createEmailCategory,
  createEmailDraft,
  deleteEmailAccountById,
  deleteEmailCategory,
  getAgentInPersonalWorkspace,
  getConnectionById,
  getEmailAccountByUserId,
  getEmailCategoryById,
  getEmailDraftById,
  getEmailMessageById,
  getEmailMessageWithBodyById,
  getEmailThreadById,
  getEmailThreadsByProviderThreadIds,
  getMediaInPersonalWorkspace,
  isUniqueViolationError,
  listEmailAutoDraftSenders,
  listEmailCategoriesByAccountId,
  listEmailDraftsByAccountId,
  listEmailDraftsByThreadId,
  listEmailMessagesByThreadId,
  listEmailMessagesByThreadIds,
  listEmailThreads,
  listPendingEmailDraftsByAccountId,
  removeEmailAutoDraftSender,
  updateEmailAccountSettings,
  updateEmailCategory,
  updateEmailDraft,
  updateEmailMessageFlags,
  upsertEmailMessageBodies,
  upsertEmailMessageBody,
  upsertEmailMessagesByProviderMessageId,
  upsertEmailThreadByProviderThreadId,
} from '@repo/database';
import { unbindConnectionIntegration } from '@repo/integrations';
import { logger } from '@repo/logger';
// Canonical LLM text. Must stay identical to apps/worker's message-body.ts.
import {
  buildReplyQuoteHtml,
  htmlToText,
  joinDraftContentWithQuote,
  textToHtml,
  toCanonicalText,
} from '@repo/mail/content';
import type {
  MailAddress,
  MailAttachmentInput,
  MailAttachmentMeta,
  MailProvider,
  MailIntegrationId,
  MailProviderId,
  MailMessage as ProviderMailMessage,
  MailThread as ProviderMailThread,
  SendMailInput,
  SendMailResult,
  SendMailThreadingInput,
} from '@repo/mail/provider';
import {
  excludeDraftAttachments,
  isMailNotFoundError,
  mergeDraftAttachments,
  toMailAttachmentMeta,
} from '@repo/mail/provider';
import {
  EMAIL_DRAFT_JOB,
  EMAIL_SYNC_JOB,
  emailDraftJobSchema,
  emailSyncJobSchema,
  queue,
} from '@repo/queue';
import { downloadObjectBuffer } from '@repo/storage';
import { mapSettledWithConcurrency, tryCatch } from '@repo/utils';
import {
  BadRequestException,
  InternalServerErrorException,
  NotFoundException,
} from '../exceptions';
import { getMailProviderForConnectRequest, getMailProviderForUser } from './email-provider.service';

// Fresh uploads go straight into the mail, never into R2.
const MAX_TOTAL_ATTACHMENT_BYTES = 25 * 1024 * 1024;

const TERMINAL_DRAFT_STATUSES: ReadonlySet<EmailDraftStatus> = new Set(['sent', 'discarded']);

async function loadEmailAccount({ userId }: { userId: string }): Promise<EmailAccount> {
  const { error, data: account } = await tryCatch(() => getEmailAccountByUserId({ userId }));

  if (error !== null) {
    logger.error('Failed to load email account', error);
    throw new InternalServerErrorException('Failed to load email account');
  }

  if (!account) {
    throw new NotFoundException('Mailbox is not connected');
  }

  return account;
}

export interface EmailAccountSummary {
  id: string;
  integrationId: MailIntegrationId;
  email: string;
  defaultAgentId: string | null;
  syncState: EmailAccountSyncState;
  lastSyncedAt: Date | null;
}

export interface EmailAccountStatus {
  connected: boolean;
  account: EmailAccountSummary | null;
}

function toAccountStatus(account: EmailAccount | null): EmailAccountStatus {
  if (!account) {
    return { connected: false, account: null };
  }

  return {
    connected: true,
    account: {
      id: account.id,
      integrationId: account.integrationId,
      email: account.email,
      defaultAgentId: account.defaultAgentId,
      syncState: account.syncState,
      lastSyncedAt: account.lastSyncedAt,
    },
  };
}

export async function getEmailAccountStatus({
  userId,
}: {
  userId: string;
}): Promise<EmailAccountStatus> {
  const { error, data: account } = await tryCatch(() => getEmailAccountByUserId({ userId }));

  if (error !== null) {
    logger.error('Failed to load email account', error);
    throw new InternalServerErrorException('Failed to load email account');
  }

  if (!account) {
    return toAccountStatus(null);
  }

  const connection = await getConnectionById({ id: account.connectionId });
  const needsReconnect = connection?.status === 'needs_reauth';

  const status = toAccountStatus(account);
  if (needsReconnect && status.account) {
    status.account.syncState = 'reauth_required';
  }
  return status;
}

// Descriptions go into the classifier prompt as-is. autoDraft starts off.
const DEFAULT_EMAIL_CATEGORIES: ReadonlyArray<{
  name: string;
  description: string;
  color: string;
}> = [
  {
    name: 'To Respond',
    description: 'Emails that need a personal reply from you.',
    color: '#ef4444',
  },
  {
    name: 'FYI',
    description: "Emails worth reading but that don't need a reply.",
    color: '#3b82f6',
  },
  {
    name: 'Newsletters',
    description: 'Recurring newsletters and content digests you are subscribed to.',
    color: '#8b5cf6',
  },
  {
    name: 'Marketing',
    description: 'Promotional and marketing emails from brands and services.',
    color: '#f59e0b',
  },
  {
    name: 'Notifications',
    description: 'Automated notifications and receipts from apps and services.',
    color: '#6b7280',
  },
];

export async function connectEmailAccount({
  userId,
  integrationId,
  connectionId,
}: {
  userId: string;
  integrationId: MailIntegrationId;
  connectionId: string;
}): Promise<EmailAccount> {
  const { data: existing } = await tryCatch(() => getEmailAccountByUserId({ userId }));

  if (existing) {
    throw new BadRequestException('A mailbox is already connected');
  }

  const provider = await getMailProviderForConnectRequest({
    userId,
    integrationId,
    connectionId,
  });

  const { error: profileError, data: profile } = await tryCatch(() => provider.getProfile());

  if (profileError !== null || !profile) {
    logger.error('Failed to read mailbox profile while connecting', profileError);
    throw new BadRequestException(
      'Failed to read your mailbox profile. Try reconnecting your account',
    );
  }

  const { error, data: account } = await tryCatch(() =>
    createEmailAccount({
      userId,
      connectionId,
      integrationId,
      email: profile.emailAddress,
    }),
  );

  if (error !== null || !account) {
    logger.error('Failed to create email account', error);
    throw new InternalServerErrorException('Failed to connect your mailbox');
  }

  const { error: categoriesError } = await tryCatch(() =>
    Promise.all(
      DEFAULT_EMAIL_CATEGORIES.map((category) =>
        createEmailCategory({
          accountId: account.id,
          name: category.name,
          description: category.description,
          color: category.color,
          autoDraft: false,
        }),
      ),
    ),
  );

  if (categoriesError !== null) {
    // Not fatal: categories can be added by hand.
    logger.error('Failed to seed default email categories', categoriesError);
  }

  const { error: enqueueError } = await tryCatch(() =>
    queue.emailSync().add(EMAIL_SYNC_JOB, emailSyncJobSchema.parse({ accountId: account.id })),
  );

  if (enqueueError !== null) {
    logger.error('Failed to enqueue initial email sync', enqueueError);
  }

  return account;
}

/** Messages cascade. The connection goes too when nothing else uses it. */
export async function disconnectEmailAccount({ userId }: { userId: string }): Promise<void> {
  const account = await loadEmailAccount({ userId });

  const { error } = await tryCatch(async () => {
    await deleteEmailAccountById({ id: account.id });
    await unbindConnectionIntegration({
      connectionId: account.connectionId,
      integrationId: account.integrationId,
    });
  });

  if (error !== null) {
    logger.error('Failed to disconnect email account', error);
    throw new InternalServerErrorException('Failed to disconnect your mailbox');
  }
}

/** Same jobId as the cron, so it dedupes against a queued or running sync. */
export async function syncEmailAccountNowForUser({
  userId,
}: {
  userId: string;
}): Promise<EmailAccountSummary | null> {
  const account = await loadEmailAccount({ userId });

  const { error } = await tryCatch(() =>
    queue.emailSync().add(EMAIL_SYNC_JOB, emailSyncJobSchema.parse({ accountId: account.id }), {
      jobId: account.id,
    }),
  );

  if (error !== null) {
    logger.error('Failed to enqueue manual email sync', error);
    throw new InternalServerErrorException('Failed to start sync');
  }

  return toAccountStatus(account).account;
}

export async function updateEmailAccountSettingsForUser({
  userId,
  defaultAgentId,
}: {
  userId: string;
  defaultAgentId?: string | null;
}): Promise<EmailAccount> {
  const account = await loadEmailAccount({ userId });

  if (defaultAgentId) {
    await assertPrivateWorkspaceAgent({ userId, agentId: defaultAgentId });
  }

  const { error, data: updated } = await tryCatch(() =>
    updateEmailAccountSettings({ id: account.id, defaultAgentId: defaultAgentId ?? null }),
  );

  if (error !== null || !updated) {
    logger.error('Failed to update email account settings', error);
    throw new InternalServerErrorException('Failed to update email settings');
  }

  return updated;
}

// Mail lives in the private workspace, so other agents are foreign references.
async function assertPrivateWorkspaceAgent({
  userId,
  agentId,
}: {
  userId: string;
  agentId: string;
}): Promise<Agent> {
  const { error, data: agent } = await tryCatch(() =>
    getAgentInPersonalWorkspace({ agentId, userId }),
  );

  if (error !== null) {
    logger.error('Failed to load agent', error);
    throw new InternalServerErrorException('Failed to load agent');
  }

  if (!agent) {
    throw new NotFoundException('Agent not found');
  }

  return agent;
}

export async function listEmailCategoriesForUser({
  userId,
}: {
  userId: string;
}): Promise<EmailCategory[]> {
  const account = await loadEmailAccount({ userId });

  const { error, data: categories } = await tryCatch(() =>
    listEmailCategoriesByAccountId({ accountId: account.id }),
  );

  if (error !== null || !categories) {
    logger.error('Failed to list email categories', error);
    throw new InternalServerErrorException('Failed to list email categories');
  }

  return categories;
}

export async function createEmailCategoryForUser({
  userId,
  name,
  description,
  color,
  autoDraft,
}: {
  userId: string;
  name: string;
  description?: string;
  color: string;
  autoDraft?: boolean;
}): Promise<EmailCategory> {
  const account = await loadEmailAccount({ userId });

  const { error, data: category } = await tryCatch(() =>
    createEmailCategory({
      accountId: account.id,
      name,
      description: description ?? '',
      color,
      autoDraft: autoDraft ?? false,
    }),
  );

  if (error !== null) {
    if (isUniqueViolationError(error)) {
      throw new BadRequestException(`A category named "${name}" already exists`);
    }

    logger.error('Failed to create email category', error);
    throw new InternalServerErrorException('Failed to create email category');
  }

  if (!category) {
    throw new InternalServerErrorException('Failed to create email category');
  }

  return category;
}

export async function updateEmailCategoryForUser({
  userId,
  categoryId,
  name,
  description,
  color,
  autoDraft,
}: {
  userId: string;
  categoryId: string;
  name?: string;
  description?: string;
  color?: string;
  autoDraft?: boolean;
}): Promise<EmailCategory> {
  const account = await loadEmailAccount({ userId });

  const { error, data: updated } = await tryCatch(() =>
    updateEmailCategory({
      id: categoryId,
      accountId: account.id,
      name,
      description,
      color,
      autoDraft,
    }),
  );

  if (error !== null) {
    if (name !== undefined && isUniqueViolationError(error)) {
      throw new BadRequestException(`A category named "${name}" already exists`);
    }

    logger.error('Failed to update email category', error);
    throw new InternalServerErrorException('Failed to update email category');
  }

  if (!updated) {
    throw new NotFoundException('Category not found');
  }

  return updated;
}

/** Messages keep their row; categoryId turns null. */
export async function deleteEmailCategoryForUser({
  userId,
  categoryId,
}: {
  userId: string;
  categoryId: string;
}): Promise<void> {
  const account = await loadEmailAccount({ userId });

  const { error, data: existing } = await tryCatch(() =>
    getEmailCategoryById({ id: categoryId, accountId: account.id }),
  );

  if (error !== null) {
    logger.error('Failed to load email category', error);
    throw new InternalServerErrorException('Failed to load email category');
  }

  if (!existing) {
    throw new NotFoundException('Category not found');
  }

  await tryCatch(() => deleteEmailCategory({ id: categoryId, accountId: account.id }));
}

export async function listAutoDraftSendersForUser({
  userId,
}: {
  userId: string;
}): Promise<EmailAutoDraftSender[]> {
  const account = await loadEmailAccount({ userId });

  const { error, data: senders } = await tryCatch(() =>
    listEmailAutoDraftSenders({ accountId: account.id }),
  );

  if (error !== null || !senders) {
    logger.error('Failed to list auto-draft senders', error);
    throw new InternalServerErrorException('Failed to list auto-draft senders');
  }

  return senders;
}

export async function addAutoDraftSenderForUser({
  userId,
  senderEmail,
}: {
  userId: string;
  senderEmail: string;
}): Promise<EmailAutoDraftSender> {
  const account = await loadEmailAccount({ userId });

  const { error, data: sender } = await tryCatch(() =>
    addEmailAutoDraftSender({ accountId: account.id, senderEmail }),
  );

  if (error !== null) {
    if (isUniqueViolationError(error)) {
      throw new BadRequestException(`"${senderEmail}" is already on the auto-draft list`);
    }

    logger.error('Failed to add auto-draft sender', error);
    throw new InternalServerErrorException('Failed to add auto-draft sender');
  }

  if (!sender) {
    throw new InternalServerErrorException('Failed to add auto-draft sender');
  }

  return sender;
}

/** No get-by-id lookup, so the list doubles as the 404 check. */
export async function removeAutoDraftSenderForUser({
  userId,
  senderId,
}: {
  userId: string;
  senderId: string;
}): Promise<void> {
  const account = await loadEmailAccount({ userId });

  const { error, data: senders } = await tryCatch(() =>
    listEmailAutoDraftSenders({ accountId: account.id }),
  );

  if (error !== null || !senders) {
    logger.error('Failed to load auto-draft senders', error);
    throw new InternalServerErrorException('Failed to load auto-draft senders');
  }

  if (!senders.some((sender) => sender.id === senderId)) {
    throw new NotFoundException('Sender not found');
  }

  await tryCatch(() => removeEmailAutoDraftSender({ id: senderId, accountId: account.id }));
}

export type EmailFolder = 'inbox' | 'archived' | 'trashed' | 'starred' | 'sent';

interface FolderThreadFilter {
  folder?: EmailMessageFolder;
  excludeFolders?: EmailMessageFolder[];
  isStarred?: boolean;
}

// "trashed" is the only view that includes trash.
function resolveFolderFilter(folder: EmailFolder | undefined): FolderThreadFilter {
  switch (folder) {
    case 'inbox':
      return { folder: 'inbox', excludeFolders: ['trash', 'spam', 'draft'] };
    case 'archived':
      return { folder: 'archive', excludeFolders: ['inbox', 'trash', 'spam', 'draft'] };
    case 'trashed':
      return { folder: 'trash' };
    case 'sent':
      return { folder: 'sent' };
    case 'starred':
      return { isStarred: true };
    default:
      return { excludeFolders: ['trash', 'spam', 'draft'] };
  }
}

export interface EmailThreadSummary {
  id: string;
  subject: string | null;
  snippet: string | null;
  lastMessageAt: Date | null;
  participants: EmailParticipant[];
  labelIds: string[];
  categoryId: string | null;
  isUnread: boolean;
  /** Any starred message, so the star toggle works in every folder. */
  isStarred: boolean;
  messageCount: number;
}

function hydrateThreadSummary({
  thread,
  messages,
}: {
  thread: {
    id: string;
    subject: string | null;
    snippet: string | null;
    lastMessageAt: Date | null;
    participants: EmailParticipant[];
  };
  messages: EmailMessage[];
}): EmailThreadSummary {
  const labelIds = Array.from(new Set(messages.flatMap((message) => message.labelIds)));
  const isUnread = messages.some((message) => message.isUnread);
  const isStarred = messages.some((message) => message.isStarred);
  // Newest classified message wins: sent replies are never classified.
  const categoryId =
    messages.findLast((message) => message.categoryId !== null)?.categoryId ?? null;

  return {
    id: thread.id,
    subject: thread.subject,
    snippet: thread.snippet,
    lastMessageAt: thread.lastMessageAt,
    participants: thread.participants,
    labelIds,
    categoryId,
    isUnread,
    isStarred,
    messageCount: messages.length,
  };
}

function groupMessagesByThreadId(messages: EmailMessage[]): Map<string, EmailMessage[]> {
  const messagesByThreadId = new Map<string, EmailMessage[]>();
  for (const message of messages) {
    const threadMessages = messagesByThreadId.get(message.threadId) ?? [];
    threadMessages.push(message);
    messagesByThreadId.set(message.threadId, threadMessages);
  }
  return messagesByThreadId;
}

export interface EmailThreadPage {
  threads: EmailThreadSummary[];
  hasMore: boolean;
}

/** Fetches one extra row for `hasMore`. */
export async function listEmailThreadsForUser({
  userId,
  categoryId,
  labelId,
  folder,
  unreadOnly,
  starredOnly,
  dateFrom,
  dateTo,
  page,
  limit,
}: {
  userId: string;
  categoryId?: string;
  labelId?: string;
  folder?: EmailFolder;
  unreadOnly?: boolean;
  starredOnly?: boolean;
  dateFrom?: Date;
  dateTo?: Date;
  page: number;
  limit: number;
}): Promise<EmailThreadPage> {
  const account = await loadEmailAccount({ userId });
  const offset = (page - 1) * limit;

  const folderFilter = resolveFolderFilter(folder);
  const effectiveIsStarred = folderFilter.isStarred || starredOnly ? true : undefined;

  const { error, data: rows } = await tryCatch(() =>
    listEmailThreads({
      accountId: account.id,
      categoryId,
      labelId,
      folder: folderFilter.folder,
      excludeFolders: folderFilter.excludeFolders,
      isStarred: effectiveIsStarred,
      isUnread: unreadOnly ? true : undefined,
      dateFrom,
      dateTo,
      limit: limit + 1,
      offset,
    }),
  );

  if (error !== null || !rows) {
    logger.error('Failed to list email threads', error);
    throw new InternalServerErrorException('Failed to list email threads');
  }

  const hasMore = rows.length > limit;
  const pageRows = rows.slice(0, limit);

  const { error: messagesError, data: pageMessages } = await tryCatch(() =>
    listEmailMessagesByThreadIds({ threadIds: pageRows.map((thread) => thread.id) }),
  );

  if (messagesError !== null || !pageMessages) {
    logger.error('Failed to load thread messages', messagesError);
    throw new InternalServerErrorException('Failed to load thread');
  }

  const messagesByThreadId = groupMessagesByThreadId(pageMessages);

  const threads = pageRows.map((thread) =>
    hydrateThreadSummary({ thread, messages: messagesByThreadId.get(thread.id) ?? [] }),
  );

  return { threads, hasMore };
}

export interface EmailMessageDetail {
  id: string;
  from: EmailParticipant;
  to: EmailParticipant[];
  cc: EmailParticipant[];
  subject: string | null;
  snippet: string | null;
  sentAt: Date;
  isUnread: boolean;
  isStarred: boolean;
  labelIds: string[];
  categoryId: string | null;
  needsReply: boolean;
  body: { text: string | null; html: string | null };
}

export interface EmailThreadDetail {
  thread: EmailThreadSummary;
  messages: EmailMessageDetail[];
}

/** Only missing bodies are fetched from the provider. */
export async function getEmailThreadDetailForUser({
  userId,
  threadId,
}: {
  userId: string;
  threadId: string;
}): Promise<EmailThreadDetail> {
  const account = await loadEmailAccount({ userId });
  const thread = await requireOwnedThread({ accountId: account.id, threadId });

  const { error, data: messages } = await tryCatch(() =>
    listEmailMessagesByThreadId({ threadId: thread.id }),
  );

  if (error !== null || !messages) {
    logger.error('Failed to list thread messages', error);
    throw new InternalServerErrorException('Failed to load thread');
  }

  const textByMessageId = new Map<string, string | null>();
  const htmlByMessageId = new Map<string, string | null>();
  for (const message of messages) {
    if (message.body) {
      textByMessageId.set(message.id, message.body.textBody);
      htmlByMessageId.set(message.id, message.body.htmlBody);
    }
  }

  const gapMessages = messages.filter((message) => !message.body);

  if (gapMessages.length > 0) {
    const provider = await getMailProviderForUser({ userId });
    const { error: fetchError, data: liveThread } = await tryCatch(() =>
      provider.fetchThread(thread.providerThreadId),
    );

    if (fetchError !== null || !liveThread) {
      logger.error(`Failed to live-fetch thread ${thread.providerThreadId}`, fetchError);
      throw new InternalServerErrorException('Failed to load thread from the mail provider');
    }

    const liveByProviderId = new Map(liveThread.messages.map((message) => [message.id, message]));

    const gapBodies: NewEmailMessageBody[] = [];

    for (const message of gapMessages) {
      const live = liveByProviderId.get(message.providerMessageId);
      if (!live) continue;

      const text = toCanonicalText(live.body);

      gapBodies.push({ messageId: message.id, textBody: text, htmlBody: live.body.html });
      textByMessageId.set(message.id, text);
      htmlByMessageId.set(message.id, live.body.html);
    }

    const { error: bodiesError } = await tryCatch(() => upsertEmailMessageBodies(gapBodies));
    if (bodiesError !== null) {
      logger.error(`Failed to persist bodies of thread ${thread.providerThreadId}`, bodiesError);
    }
  }

  // A pure read on purpose: marking read on GET would undo an explicit "mark unread".
  const threadSummary = hydrateThreadSummary({ thread, messages });

  return {
    thread: threadSummary,
    // Text-only messages have no HTML, and the reading pane only renders HTML.
    messages: messages.map((message) => {
      const text = textByMessageId.get(message.id) ?? null;
      const html = htmlByMessageId.get(message.id) ?? (text ? textToHtml(text) : null);

      return {
        id: message.id,
        from: message.from,
        to: message.to,
        cc: message.cc ?? [],
        subject: message.subject,
        snippet: message.snippet,
        sentAt: message.sentAt,
        isUnread: message.isUnread,
        isStarred: message.isStarred,
        labelIds: message.labelIds,
        categoryId: message.categoryId,
        needsReply: message.needsReply,
        body: { text, html },
      };
    }),
  };
}

async function requireOwnedThread({
  accountId,
  threadId,
}: {
  accountId: string;
  threadId: string;
}): Promise<EmailThreadWithMessages> {
  const { error, data: thread } = await tryCatch(() =>
    getEmailThreadById({ id: threadId, accountId }),
  );

  if (error !== null) {
    logger.error('Failed to load email thread', error);
    throw new InternalServerErrorException('Failed to load thread');
  }

  if (!thread) {
    throw new NotFoundException('Thread not found');
  }

  return thread;
}

async function requireOwnedMessage({
  accountId,
  messageId,
}: {
  accountId: string;
  messageId: string;
}): Promise<EmailMessage> {
  const { error, data: message } = await tryCatch(() => getEmailMessageById({ id: messageId }));

  if (error !== null) {
    logger.error('Failed to load email message', error);
    throw new InternalServerErrorException('Failed to load message');
  }

  if (!message || message.accountId !== accountId) {
    throw new NotFoundException('Message not found');
  }

  return message;
}

async function persistFetchedThread({
  accountId,
  mailThread,
}: {
  accountId: string;
  mailThread: ProviderMailThread;
}): Promise<EmailThreadWithMessages> {
  const lastMessage = mailThread.messages.at(-1);
  const participants = uniqueParticipants(mailThread.messages);

  const { error: threadError, data: thread } = await tryCatch(() =>
    upsertEmailThreadByProviderThreadId({
      accountId,
      providerThreadId: mailThread.id,
      subject: lastMessage?.subject ?? null,
      snippet: lastMessage?.snippet ?? null,
      lastMessageAt: lastMessage?.date ?? null,
      participants,
    }),
  );

  if (threadError !== null || !thread) {
    logger.error(`Failed to persist thread ${mailThread.id}`, threadError);
    throw new InternalServerErrorException('Failed to load thread');
  }

  const { error: messagesError, data: upsertedMessages } = await tryCatch(() =>
    upsertEmailMessagesByProviderMessageId(
      mailThread.messages.map((providerMessage) => ({
        accountId,
        threadId: thread.id,
        providerMessageId: providerMessage.id,
        from: providerMessage.from
          ? toEmailParticipant(providerMessage.from)
          : { name: null, email: '' },
        to: providerMessage.to.map(toEmailParticipant),
        cc: providerMessage.cc.map(toEmailParticipant),
        subject: providerMessage.subject,
        snippet: providerMessage.snippet,
        sentAt: providerMessage.date,
        isUnread: providerMessage.unread,
        isStarred: providerMessage.starred,
        folder: providerMessage.folder,
        labelIds: providerMessage.labelIds,
      })),
    ),
  );

  if (messagesError !== null || !upsertedMessages) {
    logger.error(`Failed to persist messages of thread ${mailThread.id}`, messagesError);
    throw new InternalServerErrorException('Failed to load thread');
  }

  const messageByProviderId = new Map(
    upsertedMessages.map((message) => [message.providerMessageId, message]),
  );
  const messages: EmailMessage[] = [];
  const bodies: NewEmailMessageBody[] = [];

  for (const providerMessage of mailThread.messages) {
    const message = messageByProviderId.get(providerMessage.id);
    if (!message) continue;

    messages.push(message);
    bodies.push({
      messageId: message.id,
      textBody: toCanonicalText(providerMessage.body),
      htmlBody: providerMessage.body.html,
    });
  }

  const { error: bodiesError } = await tryCatch(() => upsertEmailMessageBodies(bodies));
  if (bodiesError !== null) {
    logger.error(`Failed to persist bodies of thread ${mailThread.id}`, bodiesError);
  }

  return { ...thread, messages };
}

function toEmailParticipant(address: MailAddress): EmailParticipant {
  return { name: address.name ?? null, email: address.address };
}

function uniqueParticipants(messages: ProviderMailMessage[]): EmailParticipant[] {
  const byEmail = new Map<string, EmailParticipant>();

  for (const message of messages) {
    if (message.from) byEmail.set(message.from.address, toEmailParticipant(message.from));
    for (const to of message.to) byEmail.set(to.address, toEmailParticipant(to));
  }

  return Array.from(byEmail.values());
}

export interface EmailSearchPage {
  threads: EmailThreadSummary[];
  nextPageToken: string | null;
}

/** Uses the provider's native search syntax. */
export async function searchEmailForUser({
  userId,
  query,
  pageToken,
}: {
  userId: string;
  query: string;
  pageToken?: string;
}): Promise<EmailSearchPage> {
  const account = await loadEmailAccount({ userId });
  const provider = await getMailProviderForUser({ userId });

  const { error, data: result } = await tryCatch(() => provider.search(query, pageToken ?? null));

  if (error !== null || !result) {
    logger.error('Failed to search email', error);
    throw new InternalServerErrorException('Failed to search email');
  }

  const threads = await hydrateSearchThreads({
    account,
    provider,
    providerThreadIds: result.threadIds,
  });

  return { threads, nextPageToken: result.nextPageToken };
}

// Only unindexed threads are fetched live, a few at a time.
async function hydrateSearchThreads({
  account,
  provider,
  providerThreadIds,
}: {
  account: EmailAccount;
  provider: MailProvider;
  providerThreadIds: MailProviderId[];
}): Promise<EmailThreadSummary[]> {
  const { error, data: indexed } = await tryCatch(async () => {
    const localThreads = await getEmailThreadsByProviderThreadIds({
      accountId: account.id,
      providerThreadIds,
    });
    const localMessages = await listEmailMessagesByThreadIds({
      threadIds: localThreads.map((thread) => thread.id),
    });
    return { localThreads, localMessages };
  });

  if (error !== null || !indexed) {
    logger.error('Failed to load indexed search results', error);
    throw new InternalServerErrorException('Failed to load a search result');
  }

  const messagesByThreadId = groupMessagesByThreadId(indexed.localMessages);
  const localByProviderThreadId = new Map(
    indexed.localThreads.map((thread) => [thread.providerThreadId, thread]),
  );

  const missingProviderThreadIds = providerThreadIds.filter(
    (providerThreadId) => !localByProviderThreadId.has(providerThreadId),
  );
  const liveByProviderThreadId = await liveFetchSearchThreads({
    account,
    provider,
    providerThreadIds: missingProviderThreadIds,
  });

  return providerThreadIds.flatMap((providerThreadId) => {
    const local = localByProviderThreadId.get(providerThreadId);
    if (local) {
      return [
        hydrateThreadSummary({ thread: local, messages: messagesByThreadId.get(local.id) ?? [] }),
      ];
    }
    const live = liveByProviderThreadId.get(providerThreadId);
    return live ? [live] : [];
  });
}

// Graph allows 4 concurrent requests per mailbox.
const SEARCH_LIVE_FETCH_CONCURRENCY = 4;

// One failure doesn't fail the page.
async function liveFetchSearchThreads({
  account,
  provider,
  providerThreadIds,
}: {
  account: EmailAccount;
  provider: MailProvider;
  providerThreadIds: MailProviderId[];
}): Promise<Map<MailProviderId, EmailThreadSummary>> {
  const results = await mapSettledWithConcurrency(
    providerThreadIds,
    SEARCH_LIVE_FETCH_CONCURRENCY,
    async (providerThreadId) => {
      const liveThread = await provider.fetchThread(providerThreadId);
      const persisted = await persistFetchedThread({
        accountId: account.id,
        mailThread: liveThread,
      });
      return hydrateThreadSummary({ thread: persisted, messages: persisted.messages });
    },
  );

  const summaries = new Map<MailProviderId, EmailThreadSummary>();
  results.forEach((result, index) => {
    const providerThreadId = providerThreadIds[index];
    if (providerThreadId === undefined) return;
    if (result.status === 'rejected') {
      logger.error(`Failed to live-fetch search result thread ${providerThreadId}`, result.reason);
      return;
    }
    summaries.set(providerThreadId, result.value);
  });
  return summaries;
}

type MailboxAction = (
  provider: MailProvider,
  providerMessageId: MailProviderId,
) => ReturnType<MailProvider['setRead']>;

async function applyMessageAction({
  userId,
  messageId,
  action,
}: {
  userId: string;
  messageId: string;
  action: MailboxAction;
}): Promise<EmailMessage> {
  const account = await loadEmailAccount({ userId });
  const message = await requireOwnedMessage({ accountId: account.id, messageId });
  const provider = await getMailProviderForUser({ userId });

  const { error, data: result } = await tryCatch(() => action(provider, message.providerMessageId));

  if (error !== null || !result) {
    logger.error(`Failed to apply mailbox action to message ${messageId}`, error);
    throw new InternalServerErrorException('Failed to update message');
  }

  const { error: updateError, data: updated } = await tryCatch(() =>
    updateEmailMessageFlags({
      id: message.id,
      labelIds: result.labelIds,
      folder: result.folder,
      isUnread: result.unread,
      isStarred: result.starred,
    }),
  );

  if (updateError !== null) {
    logger.error(`Failed to persist mailbox action for message ${messageId}`, updateError);
  }

  return updated ?? message;
}

// A failed message falls back to its last-known row instead of failing the batch.
async function applyActionToMessages({
  provider,
  messages,
  action,
}: {
  provider: MailProvider;
  messages: EmailMessage[];
  action: MailboxAction;
}): Promise<EmailMessage[]> {
  return Promise.all(
    messages.map(async (message) => {
      const { error: actionError, data: result } = await tryCatch(() =>
        action(provider, message.providerMessageId),
      );

      if (actionError !== null || !result) {
        logger.error(`Failed to apply mailbox action to message ${message.id}`, actionError);
        return message;
      }

      const { error: updateError, data: updated } = await tryCatch(() =>
        updateEmailMessageFlags({
          id: message.id,
          labelIds: result.labelIds,
          folder: result.folder,
          isUnread: result.unread,
          isStarred: result.starred,
        }),
      );

      if (updateError !== null) {
        logger.error(`Failed to persist mailbox action for message ${message.id}`, updateError);
      }

      return updated ?? message;
    }),
  );
}

async function applyThreadAction({
  userId,
  threadId,
  action,
}: {
  userId: string;
  threadId: string;
  action: MailboxAction;
}): Promise<EmailMessage[]> {
  const account = await loadEmailAccount({ userId });
  const thread = await requireOwnedThread({ accountId: account.id, threadId });

  const { messages } = thread;

  if (messages.length === 0) {
    return [];
  }

  const provider = await getMailProviderForUser({ userId });

  return applyActionToMessages({ provider, messages, action });
}

export function setMessageArchivedForUser(params: {
  userId: string;
  messageId: string;
  archived: boolean;
}) {
  return applyMessageAction({
    userId: params.userId,
    messageId: params.messageId,
    action: (provider, id) => provider.setArchived(id, params.archived),
  });
}

export function setMessageTrashedForUser(params: {
  userId: string;
  messageId: string;
  trashed: boolean;
}) {
  return applyMessageAction({
    userId: params.userId,
    messageId: params.messageId,
    action: (provider, id) => provider.setTrashed(id, params.trashed),
  });
}

export function setMessageStarredForUser(params: {
  userId: string;
  messageId: string;
  starred: boolean;
}) {
  return applyMessageAction({
    userId: params.userId,
    messageId: params.messageId,
    action: (provider, id) => provider.setStarred(id, params.starred),
  });
}

export function setMessageReadForUser(params: {
  userId: string;
  messageId: string;
  read: boolean;
}) {
  return applyMessageAction({
    userId: params.userId,
    messageId: params.messageId,
    action: (provider, id) => provider.setRead(id, params.read),
  });
}

export function setThreadArchivedForUser(params: {
  userId: string;
  threadId: string;
  archived: boolean;
}) {
  return applyThreadAction({
    userId: params.userId,
    threadId: params.threadId,
    action: (provider, id) => provider.setArchived(id, params.archived),
  });
}

export function setThreadTrashedForUser(params: {
  userId: string;
  threadId: string;
  trashed: boolean;
}) {
  return applyThreadAction({
    userId: params.userId,
    threadId: params.threadId,
    action: (provider, id) => provider.setTrashed(id, params.trashed),
  });
}

export interface BulkTrashThreadResult {
  threadId: string;
  ok: boolean;
}

/** One bad id doesn't reject the batch. */
export async function bulkSetThreadsTrashedForUser({
  userId,
  threadIds,
}: {
  userId: string;
  threadIds: string[];
}): Promise<BulkTrashThreadResult[]> {
  return Promise.all(
    threadIds.map(async (threadId) => {
      const { error } = await tryCatch(() =>
        setThreadTrashedForUser({ userId, threadId, trashed: true }),
      );

      if (error !== null) {
        logger.error(`Failed to bulk-trash thread ${threadId}`, error);
        return { threadId, ok: false };
      }

      return { threadId, ok: true };
    }),
  );
}

export function setThreadStarredForUser(params: {
  userId: string;
  threadId: string;
  starred: boolean;
}) {
  return applyThreadAction({
    userId: params.userId,
    threadId: params.threadId,
    action: (provider, id) => provider.setStarred(id, params.starred),
  });
}

export function setThreadReadForUser(params: { userId: string; threadId: string; read: boolean }) {
  return applyThreadAction({
    userId: params.userId,
    threadId: params.threadId,
    action: (provider, id) => provider.setRead(id, params.read),
  });
}

function toMailAddress(email: string): MailAddress {
  return { address: email };
}

async function resolveThreading({
  provider,
  account,
  threadId,
  replyToMessageId,
}: {
  provider: MailProvider;
  account: EmailAccount;
  threadId?: string;
  replyToMessageId?: string;
}): Promise<SendMailThreadingInput | undefined> {
  if (!threadId && !replyToMessageId) {
    return undefined;
  }

  if (!threadId || !replyToMessageId) {
    throw new BadRequestException('threadId and replyToMessageId must be provided together');
  }

  const thread = await requireOwnedThread({ accountId: account.id, threadId });
  const message = await requireOwnedMessage({ accountId: account.id, messageId: replyToMessageId });

  if (message.threadId !== thread.id) {
    throw new BadRequestException('replyToMessageId does not belong to threadId');
  }

  // Message-ID and References aren't stored, so fetch them live.
  const { error, data: fullMessage } = await tryCatch(() =>
    provider.fetchMessage(message.providerMessageId, 'full'),
  );

  if (error !== null || !fullMessage) {
    logger.error(`Failed to load message ${message.id} for reply threading`, error);
    throw new InternalServerErrorException('Failed to load the message being replied to');
  }

  if (!fullMessage.messageIdHeader) {
    throw new InternalServerErrorException('The message being replied to has no Message-ID header');
  }

  return {
    threadId: thread.providerThreadId,
    inReplyToMessageId: fullMessage.messageIdHeader,
    references: fullMessage.references,
    replyToProviderMessageId: message.providerMessageId,
  };
}

async function resolveAttachments({
  userId,
  mediaIds,
  files,
}: {
  userId: string;
  mediaIds?: string[];
  files?: File[];
}): Promise<MailAttachmentInput[]> {
  const attachments: MailAttachmentInput[] = [];

  for (const file of files ?? []) {
    if (file.size === 0) continue;
    const fileBytes = await file.arrayBuffer();
    attachments.push({
      filename: file.name,
      mimeType: file.type || 'application/octet-stream',
      content: Buffer.from(fileBytes),
    });
  }

  if (mediaIds && mediaIds.length > 0) {
    const privateMedia = await loadPrivateWorkspaceMedia({ userId, mediaIds });
    for (const media of privateMedia) {
      const mediaAttachment = await downloadMediaAttachment(media);
      attachments.push(mediaAttachment);
    }
  }

  return attachments;
}

// `keptBytes` are attachments already on the mailbox draft.
function assertAttachmentsWithinBudget(
  attachments: MailAttachmentInput[],
  keptBytes: number = 0,
): void {
  const totalBytes = attachments.reduce(
    (sum, attachment) => sum + attachment.content.byteLength,
    keptBytes,
  );
  if (totalBytes > MAX_TOTAL_ATTACHMENT_BYTES) {
    throw new BadRequestException('Attachments are larger than the 25 MB limit');
  }
}

// Any id outside the private workspace rejects the request.
async function loadPrivateWorkspaceMedia({
  userId,
  mediaIds,
}: {
  userId: string;
  mediaIds: string[];
}): Promise<Media[]> {
  const { error, data: foundMedia } = await tryCatch(() =>
    getMediaInPersonalWorkspace({ ids: mediaIds, userId }),
  );

  if (error !== null || !foundMedia) {
    logger.error('Failed to load media for email attachments', error);
    throw new InternalServerErrorException('Failed to load attachment');
  }

  const mediaById = new Map(foundMedia.map((media) => [media.id, media]));
  const orderedMedia: Media[] = [];
  for (const mediaId of mediaIds) {
    const media = mediaById.get(mediaId);
    if (!media) {
      throw new BadRequestException('One of the selected attachments was not found');
    }
    orderedMedia.push(media);
  }

  return orderedMedia;
}

async function downloadMediaAttachment(media: Media): Promise<MailAttachmentInput> {
  const { error, data: object } = await tryCatch(() =>
    downloadObjectBuffer(media.bucket, media.storageKey),
  );

  if (error !== null || !object) {
    logger.error(`Failed to download media ${media.id} for email attachment`, error);
    throw new InternalServerErrorException('Failed to load attachment');
  }

  return { filename: media.filename, mimeType: media.mimeType, content: object.buffer };
}

// Filtered in memory: a thread has few drafts.
async function markMatchingDraftsSent({
  accountId,
  threadId,
  replyToMessageId,
}: {
  accountId: string;
  threadId: string;
  replyToMessageId: string;
}): Promise<void> {
  const { data: threadDrafts } = await tryCatch(() =>
    listEmailDraftsByThreadId({ threadId, accountId }),
  );

  const matching = (threadDrafts ?? []).filter(
    (draft) =>
      draft.replyToMessageId === replyToMessageId && !TERMINAL_DRAFT_STATUSES.has(draft.status),
  );

  await Promise.all(
    matching.map((draft) =>
      tryCatch(() => updateEmailDraft({ id: draft.id, accountId, status: 'sent' })),
    ),
  );
}

export interface SendEmailInput {
  userId: string;
  to: string[];
  cc?: string[];
  bcc?: string[];
  subject: string;
  html?: string;
  text?: string;
  /** Local ids; both required for a reply. */
  threadId?: string;
  replyToMessageId?: string;
  mediaIds?: string[];
  files?: File[];
  /** Marked `sent` once the send succeeds. */
  draftId?: string;
  /** The final edit made right before sending. */
  draftContent?: string;
}

export interface SentEmail {
  messageId: string;
  threadId: string;
}

function assertSendableEmailRequest({
  to,
  html,
  text,
}: {
  to: string[];
  html?: string;
  text?: string;
}): void {
  if (to.length === 0) {
    throw new BadRequestException('At least one recipient is required');
  }

  if (!html && !text) {
    throw new BadRequestException('Email body is required');
  }
}

async function sendAsNewMessage({
  provider,
  sendInput,
}: {
  provider: MailProvider;
  sendInput: SendMailInput;
}): Promise<SendMailResult> {
  const { error, data: result } = await tryCatch(() => provider.send(sendInput));

  if (error !== null || !result) {
    logger.error('Failed to send email', error);
    throw new InternalServerErrorException('Failed to send email');
  }

  return result;
}

function buildOutgoingMessage({
  to,
  cc,
  bcc,
  subject,
  html,
  text,
  thread,
}: {
  to: string[];
  cc?: string[];
  bcc?: string[];
  subject: string;
  html?: string;
  text?: string;
  thread?: SendMailThreadingInput;
}): SendMailInput {
  return {
    to: to.map(toMailAddress),
    cc: cc?.map(toMailAddress),
    bcc: bcc?.map(toMailAddress),
    subject,
    html,
    text,
    thread,
  };
}

// Its own draft and other drafts answering the same message.
async function recordSentEmail({
  accountId,
  draftId,
  draftContent,
  text,
  consumedProviderDraft,
  threadId,
  replyToMessageId,
}: {
  accountId: string;
  draftId?: string;
  draftContent?: string;
  text?: string;
  /** The vendor deletes a sent draft, so its id no longer resolves. */
  consumedProviderDraft?: boolean;
  threadId?: string;
  replyToMessageId?: string;
}): Promise<void> {
  if (draftId) {
    // `content` and `text` must never drift.
    await tryCatch(() =>
      updateEmailDraft({
        id: draftId,
        accountId,
        status: 'sent',
        ...(consumedProviderDraft ? { providerDraftId: null } : {}),
        ...(draftContent !== undefined
          ? { content: draftContent, text: text ?? htmlToText(draftContent) }
          : {}),
      }),
    );
  }

  if (threadId && replyToMessageId) {
    await markMatchingDraftsSent({ accountId, threadId, replyToMessageId });
  }
}

/** The sent message reaches the local index through the next sync. */
export async function sendEmailForUser(input: SendEmailInput): Promise<SentEmail> {
  const {
    userId,
    to,
    cc,
    bcc,
    subject,
    html,
    text,
    threadId,
    replyToMessageId,
    mediaIds,
    files,
    draftId,
    draftContent,
  } = input;

  assertSendableEmailRequest({ to, html, text });

  const account = await loadEmailAccount({ userId });
  const provider = await getMailProviderForUser({ userId });

  const thread = await resolveThreading({ provider, account, threadId, replyToMessageId });
  const attachments = await resolveAttachments({ userId, mediaIds, files });
  assertAttachmentsWithinBudget(attachments);

  const message = buildOutgoingMessage({ to, cc, bcc, subject, html, text, thread });
  const sendInput: SendMailInput = {
    ...message,
    attachments: attachments.length > 0 ? attachments : undefined,
  };
  const result = await sendAsNewMessage({ provider, sendInput });

  await recordSentEmail({
    accountId: account.id,
    draftId,
    draftContent,
    text,
    threadId,
    replyToMessageId,
  });

  return { messageId: result.messageId, threadId: result.threadId };
}

/** Not an HTTPException: the controller returns the existing draft in the 409 body. */
export class ActiveDraftConflictError extends Error {
  constructor(public readonly draft: EmailDraft) {
    super('Thread already has an active draft');
  }
}

async function assertNoActiveDraftOnThread({
  accountId,
  threadId,
}: {
  accountId: string;
  threadId: string;
}): Promise<void> {
  const { data: threadDrafts } = await tryCatch(() =>
    listEmailDraftsByThreadId({ accountId, threadId }),
  );

  const active = (threadDrafts ?? []).find((draft) => !TERMINAL_DRAFT_STATUSES.has(draft.status));

  if (active) {
    throw new ActiveDraftConflictError(active);
  }
}

async function insertEmailDraft(values: NewEmailDraft): Promise<EmailDraft> {
  const { error, data: draft } = await tryCatch(() => createEmailDraft(values));

  if (error !== null || !draft) {
    logger.error('Failed to create email draft', error);
    throw new InternalServerErrorException('Failed to create draft');
  }

  return draft;
}

// Content is fetched when the entry is written.
async function resolveForwardAttachments({
  provider,
  message,
}: {
  provider: MailProvider;
  message: EmailMessage;
}): Promise<EmailDraftAttachment[]> {
  const { error, data: fullMessage } = await tryCatch(() =>
    provider.fetchMessage(message.providerMessageId, 'full'),
  );

  if (error !== null || !fullMessage) {
    logger.error(`Failed to load message ${message.id} for forward attachments`, error);
    throw new InternalServerErrorException('Failed to load the message being forwarded');
  }

  return fullMessage.body.attachments.map((attachment) => ({
    id: crypto.randomUUID(),
    providerMessageId: message.providerMessageId,
    providerAttachmentId: attachment.attachmentId,
    partId: attachment.partId,
    filename: attachment.filename,
    mimeType: attachment.mimeType,
    size: attachment.size,
    contentId: attachment.contentId ?? null,
    inline: attachment.inline,
  }));
}

// Bodies are persisted lazily, so fetch if missing. Plain text goes through `textToHtml`, not markdown.
async function resolveMessageHtmlForQuote({
  provider,
  message,
}: {
  provider: MailProvider;
  message: EmailMessage;
}): Promise<string> {
  const { data: withBody } = await tryCatch(() => getEmailMessageWithBodyById({ id: message.id }));

  if (withBody?.body?.htmlBody) {
    return withBody.body.htmlBody;
  }

  const { error, data: liveMessage } = await tryCatch(() =>
    provider.fetchMessage(message.providerMessageId, 'full'),
  );

  if (error !== null || !liveMessage) {
    logger.error(`Failed to load message ${message.id} body for reply quoting`, error);
    throw new InternalServerErrorException('Failed to load the message being replied to');
  }

  // Null only for an empty body, which quotes as empty.
  const text = toCanonicalText(liveMessage.body) ?? '';

  await tryCatch(() =>
    upsertEmailMessageBody({
      messageId: message.id,
      textBody: text,
      htmlBody: liveMessage.body.html,
    }),
  );

  return liveMessage.body.html ?? textToHtml(text);
}

export interface ReplyDraftQuote {
  quotedHtml: string;
  quotedText: string;
}

// The draft is a server object, so the quote is stored at creation.
async function buildReplyDraftQuote({
  provider,
  message,
}: {
  provider: MailProvider;
  message: EmailMessage;
}): Promise<ReplyDraftQuote> {
  const html = await resolveMessageHtmlForQuote({ provider, message });

  const content = buildReplyQuoteHtml({
    from: toMailAddressFromParticipant(message.from),
    date: message.sentAt,
    html,
  });

  return { quotedHtml: content, quotedText: htmlToText(content) };
}

interface ReplyRecipients {
  to: EmailParticipant[];
  cc: EmailParticipant[];
}

/** Without the user, each address once. */
function resolveReplyAllRecipients({
  message,
  ownEmail,
}: {
  message: Pick<EmailMessage, 'from' | 'to' | 'cc'>;
  ownEmail: string;
}): ReplyRecipients {
  const own = ownEmail.toLowerCase();
  const sender = message.from.email.toLowerCase();
  const taken = new Set([own]);

  function takeNew(participants: EmailParticipant[]): EmailParticipant[] {
    return participants.filter(({ email }) => {
      const address = email.toLowerCase();
      if (taken.has(address)) return false;
      taken.add(address);
      return true;
    });
  }

  if (sender === own) {
    const to = takeNew(message.to ?? []);
    const cc = takeNew(message.cc ?? []);
    return { to: to.length > 0 ? to : [message.from], cc };
  }

  taken.add(sender);
  return { to: [message.from], cc: takeNew([...(message.to ?? []), ...(message.cc ?? [])]) };
}

/** 409 when the thread already has a non-terminal draft. */
export async function createEmailDraftForUser({
  userId,
  kind,
  threadId,
  replyToMessageId,
  replyAll,
}: {
  userId: string;
  kind: EmailDraftKind;
  threadId?: string;
  replyToMessageId?: string;
  replyAll?: boolean;
}): Promise<EmailDraft> {
  const account = await loadEmailAccount({ userId });

  if (replyAll && kind !== 'reply') {
    throw new BadRequestException('replyAll is only allowed for a reply draft');
  }

  if (kind === 'new') {
    if (threadId || replyToMessageId) {
      throw new BadRequestException('A new-mail draft must not reference a thread or message');
    }

    return insertEmailDraft({
      accountId: account.id,
      origin: 'user',
      kind,
      threadId: null,
      replyToMessageId: null,
      to: [],
      cc: [],
      bcc: [],
      subject: null,
      content: '',
      text: '',
      attachments: [],
      status: 'ready',
    });
  }

  if (!threadId || !replyToMessageId) {
    throw new BadRequestException(`A ${kind} draft requires both threadId and replyToMessageId`);
  }

  const thread = await requireOwnedThread({ accountId: account.id, threadId });
  const message = await requireOwnedMessage({ accountId: account.id, messageId: replyToMessageId });

  if (message.threadId !== thread.id) {
    throw new BadRequestException('replyToMessageId does not belong to threadId');
  }

  await assertNoActiveDraftOnThread({ accountId: account.id, threadId: thread.id });

  const provider = await getMailProviderForUser({ userId });
  const { quotedHtml, quotedText } = await buildReplyDraftQuote({ provider, message });
  const attachments =
    kind === 'forward' ? await resolveForwardAttachments({ provider, message }) : [];
  const plainRecipients = { to: kind === 'reply' ? [message.from] : [], cc: [] };
  const { to, cc } = replyAll
    ? resolveReplyAllRecipients({ message, ownEmail: account.email })
    : plainRecipients;

  return insertEmailDraft({
    accountId: account.id,
    origin: 'user',
    kind,
    threadId: thread.id,
    replyToMessageId: message.id,
    to,
    cc,
    bcc: [],
    subject: thread.subject,
    content: '',
    text: '',
    quotedHtml,
    quotedText,
    attachments,
    status: 'ready',
  });
}

export async function listEmailDraftsForUser({
  userId,
  threadId,
}: {
  userId: string;
  threadId?: string;
}): Promise<EmailDraft[]> {
  const account = await loadEmailAccount({ userId });

  if (threadId) {
    await requireOwnedThread({ accountId: account.id, threadId });

    const { error, data: drafts } = await tryCatch(() =>
      listEmailDraftsByThreadId({ accountId: account.id, threadId }),
    );

    if (error !== null || !drafts) {
      logger.error('Failed to list thread drafts', error);
      throw new InternalServerErrorException('Failed to list drafts');
    }

    return drafts;
  }

  const { error, data: drafts } = await tryCatch(() =>
    listEmailDraftsByAccountId({ accountId: account.id }),
  );

  if (error !== null || !drafts) {
    logger.error('Failed to list account drafts', error);
    throw new InternalServerErrorException('Failed to list drafts');
  }

  return drafts;
}

export async function getEmailDraftForUser({
  userId,
  draftId,
}: {
  userId: string;
  draftId: string;
}): Promise<EmailDraft> {
  const account = await loadEmailAccount({ userId });
  return requireOwnedDraft({ accountId: account.id, draftId });
}

const REVIEWABLE_DRAFT_STATUSES: EmailDraftStatus[] = ['generating', 'ready'];

export async function listPendingEmailDraftsForUser({
  userId,
}: {
  userId: string;
}): Promise<EmailDraft[]> {
  const account = await loadEmailAccount({ userId });

  const { error, data: drafts } = await tryCatch(() =>
    listPendingEmailDraftsByAccountId({
      accountId: account.id,
      statuses: REVIEWABLE_DRAFT_STATUSES,
    }),
  );

  if (error !== null || !drafts) {
    logger.error('Failed to list pending drafts', error);
    throw new InternalServerErrorException('Failed to list drafts');
  }

  return drafts;
}

async function requireOwnedDraft({
  accountId,
  draftId,
}: {
  accountId: string;
  draftId: string;
}): Promise<EmailDraft> {
  const { error, data: draft } = await tryCatch(() =>
    getEmailDraftById({ id: draftId, accountId }),
  );

  if (error !== null) {
    logger.error('Failed to load email draft', error);
    throw new InternalServerErrorException('Failed to load draft');
  }

  if (!draft) {
    throw new NotFoundException('Draft not found');
  }

  return draft;
}

function toMailAddressFromParticipant(participant: EmailParticipant): MailAddress {
  return { name: participant.name ?? undefined, address: participant.email };
}

type PendingDraftAttachment = EmailDraftAttachment & { providerMessageId: string };

type DraftAttachmentLists = Pick<EmailDraft, 'attachments' | 'removedAttachments'>;

function isPendingAttachment(
  attachment: EmailDraftAttachment,
): attachment is PendingDraftAttachment {
  return attachment.providerMessageId !== null;
}

async function loadPendingAttachment({
  provider,
  attachment,
}: {
  provider: MailProvider;
  attachment: PendingDraftAttachment;
}): Promise<MailAttachmentInput> {
  const { error, data: content } = await tryCatch(() =>
    provider.getAttachment(attachment.providerMessageId, attachment.providerAttachmentId),
  );

  if (error !== null || !content) {
    logger.error(`Failed to fetch draft attachment ${attachment.providerAttachmentId}`, error);
    throw new InternalServerErrorException('Failed to load a forwarded attachment');
  }

  return {
    filename: attachment.filename,
    mimeType: attachment.mimeType,
    content: content.data,
    ...(attachment.contentId ? { contentId: attachment.contentId } : {}),
  };
}

// Bytes are never stored on our side.
function loadPendingAttachments({
  provider,
  draft,
}: {
  provider: MailProvider;
  draft: EmailDraft;
}): Promise<MailAttachmentInput[]> {
  return Promise.all(
    draft.attachments
      .filter(isPendingAttachment)
      .map((attachment) => loadPendingAttachment({ provider, attachment })),
  );
}

/** Without attachments. */
async function buildDraftMailInput({
  provider,
  account,
  draft,
}: {
  provider: MailProvider;
  account: EmailAccount;
  draft: EmailDraft;
}): Promise<SendMailInput> {
  // Dropping threading on one save detaches the draft. Unthreaded once the source message is purged.
  const thread =
    draft.threadId && draft.replyToMessageId
      ? await resolveThreading({
          provider,
          account,
          threadId: draft.threadId,
          replyToMessageId: draft.replyToMessageId,
        })
      : undefined;

  const { html, text } = joinDraftContentWithQuote({
    content: draft.content,
    text: draft.text,
    quotedHtml: draft.quotedHtml,
    quotedText: draft.quotedText,
  });

  return {
    to: draft.to.map(toMailAddressFromParticipant),
    cc: draft.cc.length > 0 ? draft.cc.map(toMailAddressFromParticipant) : undefined,
    bcc: draft.bcc.length > 0 ? draft.bcc.map(toMailAddressFromParticipant) : undefined,
    subject: draft.subject ?? '',
    html,
    text,
    thread,
  };
}

/** A never-written entry must not take out another file. */
function locateRemovedAttachments(
  { attachments, removedAttachments }: DraftAttachmentLists,
  onMailboxDraft: MailAttachmentMeta[],
): EmailDraftAttachment[] {
  const known = attachments
    .concat(removedAttachments)
    .filter((entry) => !isPendingAttachment(entry));
  const unaccounted = excludeDraftAttachments(onMailboxDraft, known.map(toMailAttachmentMeta));

  return removedAttachments.flatMap((entry) => {
    if (!isPendingAttachment(entry)) return [entry];

    // Name and type only: Outlook reports another size for a copy.
    const index = unaccounted.findIndex(
      (meta) => meta.filename === entry.filename && meta.mimeType === entry.mimeType,
    );
    if (index === -1) return [];

    return unaccounted.splice(index, 1).map((found) => ({
      ...entry,
      providerMessageId: null,
      providerAttachmentId: found.attachmentId,
      partId: found.partId,
      size: found.size,
    }));
  });
}

async function loadMailboxAttachments({
  provider,
  providerDraftId,
}: {
  provider: MailProvider;
  providerDraftId: MailProviderId;
}): Promise<MailAttachmentMeta[]> {
  const { body } = await provider.getDraft(providerDraftId);
  return body.attachments;
}

// The stored change may already be on the mailbox draft.
async function compareWithMailboxDraft({
  provider,
  providerDraftId,
  draft,
}: {
  provider: MailProvider;
  providerDraftId: MailProviderId;
  draft: EmailDraft;
}): Promise<EmailDraft> {
  const onMailboxDraft = await loadMailboxAttachments({ provider, providerDraftId });
  const removedAttachments = locateRemovedAttachments(draft, onMailboxDraft);
  const attachments = mergeDraftAttachments(
    { attachments: draft.attachments, removedAttachments },
    onMailboxDraft,
    { localChanges: 'maybe-written' },
  );

  return { ...draft, attachments, removedAttachments };
}

interface SendOnlyFiles {
  files: MailAttachmentInput[];
  /** Before the send attempt. */
  attachmentsBefore: MailAttachmentMeta[];
}

const NO_SEND_ONLY_FILES: SendOnlyFiles = { files: [], attachmentsBefore: [] };

// The mailbox doesn't report parameters such as `;charset=utf-8`.
function toBaseMimeType(mimeType: string): string {
  const [baseType = mimeType] = mimeType.split(';');
  return baseType.trim().toLowerCase();
}

/** The files this send attempt added. */
function findSendOnlyAttachments(
  onMailboxDraft: MailAttachmentMeta[],
  { files, attachmentsBefore }: SendOnlyFiles,
): MailAttachmentMeta[] {
  const added = excludeDraftAttachments(onMailboxDraft, attachmentsBefore);

  return files.flatMap((file) => {
    // Added files come last, so a forwarded file of the same name stays.
    const index = added.findLastIndex(
      (meta) =>
        meta.filename === file.filename &&
        toBaseMimeType(meta.mimeType) === toBaseMimeType(file.mimeType),
    );
    return index === -1 ? [] : added.splice(index, 1);
  });
}

/** The one write-back for autosave and send. */
async function writeDraftToMailbox({
  provider,
  draft,
  message,
  sendOnly,
}: {
  provider: MailProvider;
  draft: EmailDraft;
  message: SendMailInput;
  sendOnly: SendOnlyFiles;
}): Promise<EmailDraft> {
  const { providerDraftId } = draft;
  const current =
    providerDraftId && !draft.attachmentsSyncedAt
      ? await compareWithMailboxDraft({ provider, providerDraftId, draft })
      : draft;

  const pendingAttachments = await loadPendingAttachments({ provider, draft: current });
  const newAttachments = pendingAttachments.concat(sendOnly.files);
  const keptBytes = current.attachments
    .filter((attachment) => !isPendingAttachment(attachment))
    .reduce((sum, attachment) => sum + attachment.size, 0);
  assertAttachmentsWithinBudget(newAttachments, keptBytes);

  const input: SendMailInput = {
    ...message,
    attachments: newAttachments.length > 0 ? newAttachments : undefined,
  };
  const written = providerDraftId
    ? await provider.updateDraft(providerDraftId, {
        ...input,
        removeAttachments: current.removedAttachments.map(toMailAttachmentMeta),
      })
    : await provider.createDraft(input);

  // They are gone after a send, and removed again after a failed one.
  const sendOnlyAttachments = new Set(findSendOnlyAttachments(written.body.attachments, sendOnly));
  const attachments = mergeDraftAttachments(
    current,
    written.body.attachments.filter((attachment) => !sendOnlyAttachments.has(attachment)),
    { localChanges: 'written' },
  );

  const updated = await updateEmailDraft({
    id: draft.id,
    accountId: draft.accountId,
    providerDraftId: written.id,
    attachments,
    removedAttachments: [],
    attachmentsSyncedAt: new Date(),
  });

  return updated ?? draft;
}

// A response can be lost after the write, so the next write reads the draft first.
async function markAttachmentsUnsynced(draft: EmailDraft): Promise<EmailDraft> {
  const { error, data: updated } = await tryCatch(() =>
    updateEmailDraft({ id: draft.id, accountId: draft.accountId, attachmentsSyncedAt: null }),
  );

  if (error !== null) {
    logger.error(`Failed to mark the attachments of draft ${draft.id} as unsynced`, error);
  }

  return updated ?? draft;
}

// An abandoned compose must not leave anything in the real mailbox.
function isDraftEmpty(draft: EmailDraft): boolean {
  return (
    draft.to.length === 0 &&
    draft.cc.length === 0 &&
    draft.bcc.length === 0 &&
    draft.content.trim().length === 0 &&
    draft.attachments.length === 0 &&
    draft.removedAttachments.length === 0
  );
}

// A provider failure must not fail the autosave.
async function pushDraftToProvider({
  userId,
  account,
  draft,
}: {
  userId: string;
  account: EmailAccount;
  draft: EmailDraft;
}): Promise<EmailDraft> {
  const { error, data: pushed } = await tryCatch(async () => {
    const provider = await getMailProviderForUser({ userId });
    const message = await buildDraftMailInput({ provider, account, draft });
    return writeDraftToMailbox({ provider, draft, message, sendOnly: NO_SEND_ONLY_FILES });
  });

  if (error !== null || !pushed) {
    logger.error(`Failed to push draft ${draft.id} to the mail provider`, error);
    return markAttachmentsUnsynced(draft);
  }

  return pushed;
}

// With attachments, only `flush` triggers a write-back.
async function pushDraftToProviderIfDue({
  userId,
  account,
  draft,
  flush,
}: {
  userId: string;
  account: EmailAccount;
  draft: EmailDraft;
  flush: boolean;
}): Promise<EmailDraft> {
  const dueForPush = draft.attachments.length === 0 || flush;

  if (!dueForPush || isDraftEmpty(draft)) {
    return draft;
  }

  return pushDraftToProvider({ userId, account, draft });
}

// The client repeats removed ids on each save, so unknown ids are skipped.
function removeDraftAttachments(draft: EmailDraft, removedIds: string[]): DraftAttachmentLists {
  const ids = new Set(removedIds);
  // A never-written entry is on the draft only if a write got no answer.
  const mayBeWritten = draft.providerDraftId !== null && draft.attachmentsSyncedAt === null;
  const removedFromMailboxDraft = draft.attachments.filter(
    (attachment) => ids.has(attachment.id) && (!isPendingAttachment(attachment) || mayBeWritten),
  );

  return {
    attachments: draft.attachments.filter((attachment) => !ids.has(attachment.id)),
    removedAttachments: draft.removedAttachments.concat(removedFromMailboxDraft),
  };
}

/** `flush` is never persisted. */
export async function updateEmailDraftForUser({
  userId,
  draftId,
  to,
  cc,
  bcc,
  subject,
  content,
  text,
  removedAttachmentIds,
  flush,
}: {
  userId: string;
  draftId: string;
  to?: EmailParticipant[];
  cc?: EmailParticipant[];
  bcc?: EmailParticipant[];
  subject?: string | null;
  content?: string;
  text?: string;
  removedAttachmentIds?: string[];
  flush?: boolean;
}): Promise<EmailDraft> {
  const account = await loadEmailAccount({ userId });
  const existing = await requireOwnedDraft({ accountId: account.id, draftId });

  if (TERMINAL_DRAFT_STATUSES.has(existing.status)) {
    throw new BadRequestException(`Draft is already ${existing.status}`);
  }

  const { error, data: updated } = await tryCatch(() =>
    updateEmailDraft({
      id: draftId,
      accountId: account.id,
      ...(to !== undefined ? { to } : {}),
      ...(cc !== undefined ? { cc } : {}),
      ...(bcc !== undefined ? { bcc } : {}),
      ...(subject !== undefined ? { subject } : {}),
      ...(content !== undefined ? { content } : {}),
      ...(text !== undefined ? { text } : {}),
      ...(removedAttachmentIds?.length
        ? removeDraftAttachments(existing, removedAttachmentIds)
        : {}),
    }),
  );

  if (error !== null || !updated) {
    logger.error('Failed to update draft', error);
    throw new InternalServerErrorException('Failed to update draft');
  }

  return pushDraftToProviderIfDue({ userId, account, draft: updated, flush: flush === true });
}

// Already gone counts as success.
async function deleteProviderDraftTolerating404({
  userId,
  providerDraftId,
  draftId,
}: {
  userId: string;
  providerDraftId: string;
  draftId: string;
}): Promise<void> {
  const provider = await getMailProviderForUser({ userId });
  const { error } = await tryCatch(() => provider.deleteDraft(providerDraftId));

  if (error !== null && !isMailNotFoundError(error)) {
    logger.error(`Failed to delete provider draft for local draft ${draftId}`, error);
    throw new InternalServerErrorException('Failed to discard draft');
  }
}

export async function discardEmailDraftForUser({
  userId,
  draftId,
}: {
  userId: string;
  draftId: string;
}): Promise<EmailDraft> {
  const account = await loadEmailAccount({ userId });
  const draft = await requireOwnedDraft({ accountId: account.id, draftId });

  if (draft.providerDraftId) {
    await deleteProviderDraftTolerating404({
      userId,
      providerDraftId: draft.providerDraftId,
      draftId: draft.id,
    });
  }

  const { error, data: updated } = await tryCatch(() =>
    updateEmailDraft({
      id: draftId,
      accountId: account.id,
      status: 'discarded',
      ...(draft.providerDraftId ? { providerDraftId: null } : {}),
    }),
  );

  if (error !== null || !updated) {
    logger.error('Failed to discard draft', error);
    throw new InternalServerErrorException('Failed to discard draft');
  }

  return updated;
}

// So a retry doesn't add the files twice.
async function removeSendOnlyFiles({
  provider,
  providerDraftId,
  message,
  sendOnly,
}: {
  provider: MailProvider;
  providerDraftId: MailProviderId;
  message: SendMailInput;
  sendOnly: SendOnlyFiles;
}): Promise<void> {
  if (sendOnly.files.length === 0) return;

  const { error } = await tryCatch(async () => {
    const onMailboxDraft = await loadMailboxAttachments({ provider, providerDraftId });
    const leftovers = findSendOnlyAttachments(onMailboxDraft, sendOnly);
    if (leftovers.length === 0) return;
    await provider.updateDraft(providerDraftId, { ...message, removeAttachments: leftovers });
  });

  // A gone draft has nothing to clean up.
  if (error !== null && !isMailNotFoundError(error)) {
    logger.error(`Failed to remove the added files from draft ${providerDraftId}`, error);
  }
}

// The panel's debounced write-back may be stale.
async function sendMailboxDraft({
  provider,
  providerDraftId,
  draft,
  message,
  files,
}: {
  provider: MailProvider;
  providerDraftId: MailProviderId;
  draft: EmailDraft;
  message: SendMailInput;
  files: MailAttachmentInput[];
}): Promise<SendMailResult> {
  const saveFailed = 'Failed to save the draft before sending';
  const { error: readError, data: attachmentsBefore } = await tryCatch(async () =>
    files.length > 0 ? loadMailboxAttachments({ provider, providerDraftId }) : [],
  );

  if (readError !== null || !attachmentsBefore) {
    logger.error(`Failed to read draft ${providerDraftId} before send`, readError);
    throw new InternalServerErrorException(saveFailed);
  }

  const sendOnly: SendOnlyFiles = { files, attachmentsBefore };
  const undoFailedSend = async () => {
    await removeSendOnlyFiles({ provider, providerDraftId, message, sendOnly });
    await markAttachmentsUnsynced(draft);
  };

  const { error: writeError } = await tryCatch(() =>
    writeDraftToMailbox({ provider, draft, message, sendOnly }),
  );

  if (writeError !== null) {
    logger.error(`Failed to flush draft ${providerDraftId} before send`, writeError);
    await undoFailedSend();
    if (writeError instanceof BadRequestException) throw writeError;
    throw new InternalServerErrorException(saveFailed);
  }

  const { error: sendError, data: result } = await tryCatch(() =>
    provider.sendDraft(providerDraftId),
  );

  if (sendError !== null || !result) {
    logger.error(`Failed to send draft ${providerDraftId}`, sendError);
    await undoFailedSend();
    throw new InternalServerErrorException('Failed to send email');
  }

  return result;
}

async function sendUnwrittenDraft({
  provider,
  draft,
  message,
  files,
}: {
  provider: MailProvider;
  draft: EmailDraft;
  message: SendMailInput;
  files: MailAttachmentInput[];
}): Promise<SendMailResult> {
  const pendingAttachments = await loadPendingAttachments({ provider, draft });
  const attachments = pendingAttachments.concat(files);
  assertAttachmentsWithinBudget(attachments);

  const sendInput: SendMailInput = {
    ...message,
    attachments: attachments.length > 0 ? attachments : undefined,
  };
  return sendAsNewMessage({ provider, sendInput });
}

interface SentParts {
  html?: string;
  text?: string;
}

// A part the request left out stays left out.
function joinSentPartsWithQuote({
  draft,
  html,
  text,
}: {
  draft: EmailDraft;
  html?: string;
  text?: string;
}): SentParts {
  const joined = joinDraftContentWithQuote({
    content: html ?? '',
    text: text ?? '',
    quotedHtml: draft.quotedHtml,
    quotedText: draft.quotedText,
  });

  return {
    html: html === undefined ? undefined : joined.html,
    text: text === undefined ? undefined : joined.text,
  };
}

/** Threads from the draft, not the request. */
export async function sendEmailDraftForUser({
  userId,
  draftId,
  to,
  cc,
  bcc,
  subject,
  html,
  text,
  content,
  mediaIds,
  files,
}: {
  userId: string;
  draftId: string;
  to: string[];
  cc?: string[];
  bcc?: string[];
  subject: string;
  html?: string;
  text?: string;
  /** The final edit, if any. */
  content?: string;
  mediaIds?: string[];
  files?: File[];
}): Promise<SentEmail> {
  const account = await loadEmailAccount({ userId });
  const draft = await requireOwnedDraft({ accountId: account.id, draftId });

  if (TERMINAL_DRAFT_STATUSES.has(draft.status)) {
    throw new BadRequestException(`Draft is already ${draft.status}`);
  }

  assertSendableEmailRequest({ to, html, text });

  const provider = await getMailProviderForUser({ userId });
  // Without a source message or thread, send as a new thread.
  const threadId = draft.threadId && draft.replyToMessageId ? draft.threadId : undefined;
  const replyToMessageId = draft.replyToMessageId ?? undefined;
  const thread = threadId
    ? await resolveThreading({ provider, account, threadId, replyToMessageId })
    : undefined;
  const addedFiles = await resolveAttachments({ userId, mediaIds, files });
  const message = buildOutgoingMessage({
    to,
    cc,
    bcc,
    subject,
    ...joinSentPartsWithQuote({ draft, html, text }),
    thread,
  });

  const { providerDraftId } = draft;
  const result = providerDraftId
    ? await sendMailboxDraft({
        provider,
        providerDraftId,
        draft,
        message,
        files: addedFiles,
      })
    : await sendUnwrittenDraft({ provider, draft, message, files: addedFiles });

  await recordSentEmail({
    accountId: account.id,
    draftId: draft.id,
    draftContent: content,
    text,
    consumedProviderDraft: providerDraftId !== null,
    threadId,
    replyToMessageId,
  });

  return { messageId: result.messageId, threadId: result.threadId };
}

/** Only enqueues; the worker owns the draft row. */
export async function triggerEmailDraftForUser({
  userId,
  threadId,
  replyToMessageId,
  agentId,
}: {
  userId: string;
  threadId: string;
  replyToMessageId: string;
  agentId?: string;
}): Promise<void> {
  const account = await loadEmailAccount({ userId });
  const thread = await requireOwnedThread({ accountId: account.id, threadId });
  const message = await requireOwnedMessage({ accountId: account.id, messageId: replyToMessageId });

  if (message.threadId !== thread.id) {
    throw new BadRequestException('replyToMessageId does not belong to threadId');
  }

  if (agentId) {
    await assertPrivateWorkspaceAgent({ userId, agentId });
  }

  const { error } = await tryCatch(() =>
    queue.emailDraft().add(
      EMAIL_DRAFT_JOB,
      emailDraftJobSchema.parse({
        accountId: account.id,
        threadId: thread.id,
        replyToMessageId: message.id,
        agentId,
      }),
    ),
  );

  if (error !== null) {
    logger.error('Failed to enqueue manual draft trigger', error);
    throw new InternalServerErrorException('Failed to start drafting a reply');
  }
}

/** Attachment metadata is never persisted. */
export async function listEmailMessageAttachmentsForUser({
  userId,
  messageId,
}: {
  userId: string;
  messageId: string;
}): Promise<MailAttachmentMeta[]> {
  const account = await loadEmailAccount({ userId });
  const message = await requireOwnedMessage({ accountId: account.id, messageId });
  const provider = await getMailProviderForUser({ userId });

  const { error, data: fullMessage } = await tryCatch(() =>
    provider.fetchMessage(message.providerMessageId, 'full'),
  );

  if (error !== null || !fullMessage) {
    logger.error(`Failed to load attachments for message ${messageId}`, error);
    throw new InternalServerErrorException('Failed to load message attachments');
  }

  return fullMessage.body.attachments;
}

export interface EmailAttachmentDownload {
  filename: string;
  mimeType: string;
  data: Buffer;
}

/** `partId` is stable, `attachmentId` is not. */
export async function downloadEmailAttachmentForUser({
  userId,
  messageId,
  partId,
}: {
  userId: string;
  messageId: string;
  partId: string;
}): Promise<EmailAttachmentDownload> {
  const account = await loadEmailAccount({ userId });
  const message = await requireOwnedMessage({ accountId: account.id, messageId });
  const provider = await getMailProviderForUser({ userId });

  const { error: fetchError, data: fullMessage } = await tryCatch(() =>
    provider.fetchMessage(message.providerMessageId, 'full'),
  );

  if (fetchError !== null || !fullMessage) {
    logger.error(`Failed to load message ${messageId} for attachment download`, fetchError);
    throw new InternalServerErrorException('Failed to load message');
  }

  const meta = fullMessage.body.attachments.find((attachment) => attachment.partId === partId);

  if (!meta) {
    throw new NotFoundException('Attachment not found');
  }

  const { error, data: content } = await tryCatch(() =>
    provider.getAttachment(message.providerMessageId, meta.attachmentId),
  );

  if (error !== null || !content) {
    logger.error(`Failed to download attachment ${partId}`, error);
    throw new InternalServerErrorException('Failed to download attachment');
  }

  return { filename: meta.filename, mimeType: meta.mimeType, data: content.data };
}
