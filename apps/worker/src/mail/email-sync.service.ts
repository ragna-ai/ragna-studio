import { config } from '@repo/config';
import type { EmailAccount, EmailDraft, NewEmailMessageBody } from '@repo/database';
import {
  createEmailDraft,
  deleteEmailDraft,
  deleteEmailMessagesByProviderMessageIds,
  deleteEmailThreadsIfEmpty,
  findEmailMessagesByProviderIds,
  getEmailAccountById,
  getEmailDraftByProviderDraftId,
  getEmailThreadByProviderThreadId,
  listEmailDraftsByAccountId,
  listEmptyStaleEmailDrafts,
  updateEmailAccountSyncState,
  updateEmailDraft,
  updateEmailMessagesFlags,
  upsertEmailMessageBodies,
  upsertEmailMessageByProviderMessageId,
  upsertEmailMessagesByProviderMessageId,
  upsertEmailThreadByProviderThreadId,
} from '@repo/database';
import {
  ConnectionNeedsReauthError,
  ConnectionScopesMissingError,
  getConnectionAccessToken,
} from '@repo/integrations';
import { logger } from '@repo/logger';
import { toCanonicalText } from '@repo/mail/content';
import { isMailAuthError, mergeDraftAttachments } from '@repo/mail/provider';
import type {
  MailDraft,
  MailDraftSummary,
  MailFolder,
  MailMessageMetadata,
  MailProvider,
  MailSyncChange,
  MailSyncFlagsChanged,
  MailSyncMessageAdded,
  MailSyncMessageDeleted,
} from '@repo/mail/provider';
import { EMAIL_CLASSIFY_JOB, emailClassifyJobSchema, queue } from '@repo/queue';
import { getMailProviderForAccount } from './mail-provider';
import { toPersistedBody } from './message-body';
import { fromParticipant, summarizeThread, toParticipants } from './participants';

const SEED_THREAD_COUNT = 50;

// Empty drafts untouched this long are swept.
const EMPTY_DRAFT_SWEEP_AGE_MS = 24 * 60 * 60 * 1000;

// Absorbs our own in-flight write-back and clock skew, so it isn't read as a provider edit.
const DRAFT_RECONCILE_GRACE_MS = 60 * 1000;

function isDraftMessage(message: Pick<MailMessageMetadata, 'folder'>): boolean {
  return message.folder === 'draft';
}

// Own, spam and trashed mail is stored but never classified, so it can't trigger an auto-draft.
const NON_CLASSIFIABLE_FOLDERS: MailFolder[] = ['sent', 'spam', 'trash'];

function isNonClassifiableMessage(message: Pick<MailMessageMetadata, 'folder'>): boolean {
  return NON_CLASSIFIABLE_FOLDERS.includes(message.folder);
}

export async function syncEmailAccount(accountId: string): Promise<void> {
  const account = await getEmailAccountById({ id: accountId });
  if (!account) {
    logger.warn(`Email account ${accountId} not found, skipping sync`);
    return;
  }

  await updateEmailAccountSyncState({ id: accountId, syncState: 'syncing' });

  try {
    await getConnectionAccessToken({ connectionId: account.connectionId });
    const provider = getMailProviderForAccount(account);

    if (account.syncCursor) {
      await applyIncrementalSync({ account, provider, cursor: account.syncCursor });
    } else {
      await seedInitialSync({ account, provider });
    }

    // Piggybacked on this job instead of a queue of its own.
    await reconcileDrafts({ account, provider });
    await sweepEmptyDrafts({ accountId: account.id });

    await updateEmailAccountSyncState({
      id: accountId,
      syncState: 'idle',
      lastSyncedAt: new Date(),
    });
  } catch (error) {
    if (
      error instanceof ConnectionNeedsReauthError ||
      error instanceof ConnectionScopesMissingError
    ) {
      logger.warn(`Connection of email account ${accountId} needs to be reconnected`);
      await updateEmailAccountSyncState({ id: accountId, syncState: 'reauth_required' });
      return;
    }

    await updateEmailAccountSyncState({
      id: accountId,
      syncState: isMailAuthError(error) ? 'reauth_required' : 'error',
    });
    throw error; // rethrow so BullMQ retries the job.
  }
}

// Cursor first, so nothing arriving during the search is missed. Upserts make reruns idempotent.
async function seedInitialSync({
  account,
  provider,
}: {
  account: EmailAccount;
  provider: MailProvider;
}): Promise<void> {
  const profile = await provider.getProfile();

  const threadIds = await provider.listRecentInboxThreadIds(SEED_THREAD_COUNT);
  for (const threadId of threadIds) {
    await importThread({ account, provider, providerThreadId: threadId });
  }

  await updateEmailAccountSyncState({ id: account.id, syncCursor: profile.cursor });
}

// Pre-connect mail: never classified.
async function importThread({
  account,
  provider,
  providerThreadId,
}: {
  account: EmailAccount;
  provider: MailProvider;
  providerThreadId: string;
}): Promise<void> {
  const thread = await provider.fetchThread(providerThreadId);
  if (thread.messages.length === 0) {
    return;
  }

  const summary = summarizeThread(thread.messages);
  const threadRow = await upsertEmailThreadByProviderThreadId({
    accountId: account.id,
    providerThreadId: thread.id,
    subject: summary.subject,
    snippet: summary.snippet,
    lastMessageAt: summary.lastMessageAt,
    participants: summary.participants,
  });

  // Drafts are reconciled separately, never imported as mail.
  const importedMessages = thread.messages.filter((message) => !isDraftMessage(message));

  const messageRows = await upsertEmailMessagesByProviderMessageId(
    importedMessages.map((message) => ({
      accountId: account.id,
      threadId: threadRow.id,
      providerMessageId: message.id,
      from: fromParticipant(message.from),
      to: toParticipants(message.to),
      cc: toParticipants(message.cc),
      subject: message.subject,
      snippet: message.snippet,
      sentAt: message.date,
      isUnread: message.unread,
      isStarred: message.starred,
      folder: message.folder,
      labelIds: message.labelIds,
    })),
  );
  const messageIdByProviderId = new Map(messageRows.map((row) => [row.providerMessageId, row.id]));

  const bodies: NewEmailMessageBody[] = [];
  for (const message of importedMessages) {
    const messageId = messageIdByProviderId.get(message.id);
    if (!messageId) continue;

    bodies.push({ messageId, ...toPersistedBody(message.body) });
  }

  await upsertEmailMessageBodies(bodies);
}

async function applyIncrementalSync({
  account,
  provider,
  cursor,
}: {
  account: EmailAccount;
  provider: MailProvider;
  cursor: string;
}): Promise<void> {
  const outcome = await provider.syncFromCursor(cursor);

  if (outcome.status === 'cursorExpired') {
    logger.warn(
      `Sync cursor expired for email account ${account.id}, falling back to a full resync`,
    );
    await seedInitialSync({ account, provider });
    return;
  }

  await applySyncChanges({ account, changes: outcome.changes });
  await updateEmailAccountSyncState({ id: account.id, syncCursor: outcome.nextCursor });
}

function isAdded(change: MailSyncChange): change is MailSyncMessageAdded {
  return change.type === 'added';
}

function isFlagsChanged(change: MailSyncChange): change is MailSyncFlagsChanged {
  return change.type === 'flagsChanged';
}

function isDeleted(change: MailSyncChange): change is MailSyncMessageDeleted {
  return change.type === 'deleted';
}

async function applySyncChanges({
  account,
  changes,
}: {
  account: EmailAccount;
  changes: MailSyncChange[];
}): Promise<void> {
  // Drafts are reconciled separately, never imported as mail.
  const addedChanges = changes.filter(isAdded).filter((change) => !isDraftMessage(change.message));
  const flagsChanges = changes.filter(isFlagsChanged);
  const deletedChanges = changes.filter(isDeleted);

  await applyAddedChanges({ account, changes: addedChanges });
  await applyFlagsChanges({ accountId: account.id, changes: flagsChanges });

  // `drafts.update` deletes the old message; it was never imported, so this is a no-op for it.
  const deleted = await deleteEmailMessagesByProviderMessageIds({
    accountId: account.id,
    providerMessageIds: deletedChanges.map((change) => change.messageId),
  });
  await deleteEmailThreadsIfEmpty({
    ids: [...new Set(deleted.map((message) => message.threadId))],
  });
}

// Flag events carry provider ids, so resolve them in one query.
async function applyFlagsChanges({
  accountId,
  changes,
}: {
  accountId: string;
  changes: MailSyncFlagsChanged[];
}): Promise<void> {
  if (changes.length === 0) {
    return;
  }

  const existing = await findEmailMessagesByProviderIds({
    accountId,
    providerMessageIds: changes.map((change) => change.messageId),
  });
  const existingByProviderId = new Map(
    existing.map((message) => [message.providerMessageId, message]),
  );

  // Unindexed messages have nothing to update.
  const updates = changes.flatMap((change) => {
    const message = existingByProviderId.get(change.messageId);
    if (!message) {
      return [];
    }
    return [
      {
        id: message.id,
        isUnread: change.unread,
        isStarred: change.starred,
        folder: change.folder,
        labelIds: change.labelIds,
      },
    ];
  });

  await updateEmailMessagesFlags({ updates });
}

// Graph delta can't tell created from updated, so only unindexed messages are classified.
async function applyAddedChanges({
  account,
  changes,
}: {
  account: EmailAccount;
  changes: MailSyncMessageAdded[];
}): Promise<void> {
  if (changes.length === 0) {
    return;
  }

  const existing = await findEmailMessagesByProviderIds({
    accountId: account.id,
    providerMessageIds: changes.map((change) => change.message.id),
  });
  const alreadyIndexedIds = new Set(existing.map((message) => message.providerMessageId));

  for (const change of changes) {
    await importAddedMessage({
      account,
      message: change.message,
      shouldClassify: !alreadyIndexedIds.has(change.message.id),
    });
  }
}

// Caps LLM cost when a sync surfaces old mail.
function isRecentEnoughToClassify(
  account: EmailAccount,
  message: Pick<MailMessageMetadata, 'date'>,
): boolean {
  const cutoff = Math.max(
    account.createdAt.getTime(),
    Date.now() - config.emailAutoClassifyMaxMessageAgeMs,
  );
  return message.date.getTime() >= cutoff;
}

// Sent, spam and trash are stored but not classified.
async function importAddedMessage({
  account,
  message,
  shouldClassify,
}: {
  account: EmailAccount;
  message: MailMessageMetadata;
  shouldClassify: boolean;
}): Promise<void> {
  const summary = summarizeThread([message]);
  const threadRow = await upsertEmailThreadByProviderThreadId({
    accountId: account.id,
    providerThreadId: message.threadId,
    subject: summary.subject,
    snippet: summary.snippet,
    lastMessageAt: summary.lastMessageAt,
    participants: summary.participants,
  });

  const messageRow = await upsertEmailMessageByProviderMessageId({
    accountId: account.id,
    threadId: threadRow.id,
    providerMessageId: message.id,
    from: fromParticipant(message.from),
    to: toParticipants(message.to),
    cc: toParticipants(message.cc),
    subject: message.subject,
    snippet: message.snippet,
    sentAt: message.date,
    isUnread: message.unread,
    isStarred: message.starred,
    folder: message.folder,
    labelIds: message.labelIds,
  });

  if (
    !shouldClassify ||
    isNonClassifiableMessage(message) ||
    !isRecentEnoughToClassify(account, message)
  ) {
    return;
  }

  await queue
    .emailClassify()
    .add(
      EMAIL_CLASSIFY_JOB,
      emailClassifyJobSchema.parse({ accountId: account.id, messageId: messageRow.id }),
    );
}

// Diffs the full drafts.list(), since history events can't be resolved to a draft id.
async function reconcileDrafts({
  account,
  provider,
}: {
  account: EmailAccount;
  provider: MailProvider;
}): Promise<void> {
  // Captured before listDrafts(), a stable point for discardVanishedDrafts.
  const tickStartedAt = new Date();
  const draftSummaries = await provider.listDrafts();

  for (const summary of draftSummaries) {
    await upsertReconciledDraft({ account, provider, summary });
  }

  await discardVanishedDrafts({
    account,
    tickStartedAt,
    stillPresentProviderDraftIds: new Set(draftSummaries.map((summary) => summary.id)),
  });
}

async function upsertReconciledDraft({
  account,
  provider,
  summary,
}: {
  account: EmailAccount;
  provider: MailProvider;
  summary: MailDraftSummary;
}): Promise<void> {
  const existing = await getEmailDraftByProviderDraftId({
    providerDraftId: summary.id,
    accountId: account.id,
  });

  // drafts.list() can lag behind our own send or discard; don't resurrect the row.
  if (existing && (existing.status === 'sent' || existing.status === 'discarded')) {
    return;
  }

  if (existing) {
    await refreshReconciledDraft({ account, provider, existing, summary });
    return;
  }

  await createReconciledDraft({ account, provider, summary });
}

// Refreshes only when the provider's date is newer than our row.
async function refreshReconciledDraft({
  account,
  provider,
  existing,
  summary,
}: {
  account: EmailAccount;
  provider: MailProvider;
  existing: EmailDraft;
  summary: MailDraftSummary;
}): Promise<void> {
  const isGmailNewer =
    summary.date.getTime() > existing.updatedAt.getTime() + DRAFT_RECONCILE_GRACE_MS;
  if (!isGmailNewer) {
    if (!existing.attachmentsSyncedAt) {
      await fillDraftAttachmentList({ account, provider, existing, summary });
    }
    return;
  }

  const full = await provider.getDraft(summary.id);
  const content = toCanonicalText(full.body) ?? '';

  // Only what a provider-side edit can change.
  await updateEmailDraft({
    id: existing.id,
    accountId: account.id,
    to: toParticipants(full.to),
    cc: toParticipants(full.cc),
    bcc: toParticipants(full.bcc),
    subject: full.subject,
    content,
    // The mailbox text already contains the original.
    quotedHtml: null,
    quotedText: null,
    attachments: mergeSyncedAttachments(existing, full),
    attachmentsSyncedAt: new Date(),
  });
}

// Its text may be edited here, so only the list is taken.
async function fillDraftAttachmentList({
  account,
  provider,
  existing,
  summary,
}: {
  account: EmailAccount;
  provider: MailProvider;
  existing: EmailDraft;
  summary: MailDraftSummary;
}): Promise<void> {
  const full = await provider.getDraft(summary.id);

  await updateEmailDraft({
    id: existing.id,
    accountId: account.id,
    attachments: mergeSyncedAttachments(existing, full),
    attachmentsSyncedAt: new Date(),
  });
}

// Before the first read, a stored entry may already be on the mailbox draft.
function mergeSyncedAttachments(existing: EmailDraft, mailboxDraft: MailDraft) {
  return mergeDraftAttachments(existing, mailboxDraft.body.attachments, {
    localChanges: existing.attachmentsSyncedAt ? 'unwritten' : 'maybe-written',
  });
}

async function createReconciledDraft({
  account,
  provider,
  summary,
}: {
  account: EmailAccount;
  provider: MailProvider;
  summary: MailDraftSummary;
}): Promise<void> {
  const full = await provider.getDraft(summary.id);
  const content = toCanonicalText(full.body) ?? '';

  // Never create a phantom thread for an unknown threadId.
  const thread = await getEmailThreadByProviderThreadId({
    accountId: account.id,
    providerThreadId: full.threadId,
  });

  await createEmailDraft({
    accountId: account.id,
    origin: 'user',
    // The provider doesn't say reply or forward; assume reply.
    kind: thread ? 'reply' : 'new',
    threadId: thread?.id ?? null,
    replyToMessageId: null,
    agentId: null,
    to: toParticipants(full.to),
    cc: toParticipants(full.cc),
    bcc: toParticipants(full.bcc),
    subject: full.subject,
    content,
    attachments: mergeDraftAttachments(
      { attachments: [], removedAttachments: [] },
      full.body.attachments,
      { localChanges: 'unwritten' },
    ),
    attachmentsSyncedAt: new Date(),
    status: 'ready',
    providerDraftId: summary.id,
  });
}

async function discardVanishedDrafts({
  account,
  tickStartedAt,
  stillPresentProviderDraftIds,
}: {
  account: EmailAccount;
  tickStartedAt: Date;
  stillPresentProviderDraftIds: Set<string>;
}): Promise<void> {
  // Only non-terminal drafts.
  const nonTerminalDrafts = await listEmailDraftsByAccountId({ accountId: account.id });

  for (const draft of nonTerminalDrafts) {
    if (!draft.providerDraftId || stillPresentProviderDraftIds.has(draft.providerDraftId)) {
      continue;
    }

    // A draft just pushed may be missing from this snapshot, so leave it for the next tick.
    const touchedRecently =
      draft.updatedAt.getTime() > tickStartedAt.getTime() - DRAFT_RECONCILE_GRACE_MS;
    if (touchedRecently) {
      continue;
    }

    await updateEmailDraft({ id: draft.id, accountId: account.id, status: 'discarded' });
  }
}

// Never reached the provider, so a local delete is enough.
async function sweepEmptyDrafts({ accountId }: { accountId: string }): Promise<void> {
  const staleDrafts = await listEmptyStaleEmailDrafts({
    accountId,
    olderThan: new Date(Date.now() - EMPTY_DRAFT_SWEEP_AGE_MS),
  });

  for (const draft of staleDrafts) {
    await deleteEmailDraft({ id: draft.id, accountId });
  }
}
