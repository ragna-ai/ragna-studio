import {
  getEmailAccountById,
  getEmailDraftByProviderDraftId,
  getEmailMessageById,
  getEmailThreadByProviderThreadId,
  listEmailMessagesByThreadId,
} from '@repo/database';
import type { MailSyncChange } from '@repo/mail/provider';
import { VendorApiError } from '@repo/integrations/http';
import { EMAIL_CLASSIFY_JOB, EMAIL_SYNC_JOB } from '@repo/queue';
import {
  buildFakeMailDraft,
  buildFakeMailMessage,
  buildFakeMailThread,
  fetchThreadMock,
  getDraftMock,
  listDraftsMock,
  listRecentInboxThreadIdsMock,
  enqueuedJobs,
  resetProviderMocks,
  seedEmailThreadWithMessage,
  syncFromCursorMock,
  truncateAllTables,
} from '@repo/testing';
import { beforeEach, describe, expect, test } from 'bun:test';
import { processEmailSyncJob } from '../../src/processors/email-sync.processor';
import { seedMailUser } from '../support/email-fixtures';
import { buildJob } from '../support/job';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

function syncJob(accountId: string) {
  return buildJob({ name: EMAIL_SYNC_JOB, data: { accountId } });
}

describe('processEmailSyncJob', () => {
  beforeEach(async () => {
    await truncateAllTables();
    resetProviderMocks();
  });

  test('unknown job name throws', async () => {
    const job = buildJob({ name: 'not-a-real-job', data: {} });

    await expect(processEmailSyncJob(job)).rejects.toThrow(
      'Unknown email-sync job: not-a-real-job',
    );
  });

  test('missing account is skipped without touching the provider', async () => {
    const result = await processEmailSyncJob(syncJob(Bun.randomUUIDv7()));

    expect(result).toEqual({ success: true });
    expect(listRecentInboxThreadIdsMock).not.toHaveBeenCalled();
    expect(syncFromCursorMock).not.toHaveBeenCalled();
  });

  describe('initial seed (no cursor)', () => {
    test('imports recent threads with bodies, stores the cursor and never classifies', async () => {
      const { account } = await seedMailUser();
      const message = buildFakeMailMessage({
        id: 'seed-message-1',
        threadId: 'seed-thread-1',
        subject: 'Seeded subject',
        body: { text: 'Seeded body', html: '<p>Seeded body</p>', attachments: [] },
      });
      listRecentInboxThreadIdsMock.mockResolvedValueOnce(['seed-thread-1']);
      fetchThreadMock.mockResolvedValueOnce(
        buildFakeMailThread({ id: 'seed-thread-1', messages: [message] }),
      );

      await processEmailSyncJob(syncJob(account.id));

      const thread = await getEmailThreadByProviderThreadId({
        accountId: account.id,
        providerThreadId: 'seed-thread-1',
      });
      expect(thread?.subject).toBe('Seeded subject');
      const messages = await listEmailMessagesByThreadId({ threadId: thread?.id ?? '' });
      expect(messages).toHaveLength(1);
      expect(messages[0]?.providerMessageId).toBe('seed-message-1');
      expect(enqueuedJobs(EMAIL_CLASSIFY_JOB)).toHaveLength(0);

      const synced = await getEmailAccountById({ id: account.id });
      expect(synced?.syncCursor).toBe('history-cursor-0');
      expect(synced?.syncState).toBe('idle');
      expect(synced?.lastSyncedAt).toBeInstanceOf(Date);
    });

    test('draft messages inside a thread are not imported as mail', async () => {
      const { account } = await seedMailUser();
      const inbound = buildFakeMailMessage({ id: 'seed-in', threadId: 'seed-thread-2' });
      const draft = buildFakeMailMessage({
        id: 'seed-draft',
        threadId: 'seed-thread-2',
        folder: 'draft',
      });
      listRecentInboxThreadIdsMock.mockResolvedValueOnce(['seed-thread-2']);
      fetchThreadMock.mockResolvedValueOnce(
        buildFakeMailThread({ id: 'seed-thread-2', messages: [inbound, draft] }),
      );

      await processEmailSyncJob(syncJob(account.id));

      const thread = await getEmailThreadByProviderThreadId({
        accountId: account.id,
        providerThreadId: 'seed-thread-2',
      });
      const messages = await listEmailMessagesByThreadId({ threadId: thread?.id ?? '' });
      expect(messages.map((row) => row.providerMessageId)).toEqual(['seed-in']);
    });
  });

  describe('incremental sync (cursor set)', () => {
    test('added inbound message is upserted and a classify job is enqueued', async () => {
      const { account } = await seedMailUser({ syncCursor: 'cursor-1' });
      const message = buildFakeMailMessage({ id: 'new-message', threadId: 'new-thread' });
      syncFromCursorMock.mockResolvedValueOnce({
        status: 'ok',
        changes: [{ type: 'added', message }],
        nextCursor: 'cursor-2',
      });

      await processEmailSyncJob(syncJob(account.id));

      expect(syncFromCursorMock).toHaveBeenCalledWith('cursor-1');
      const thread = await getEmailThreadByProviderThreadId({
        accountId: account.id,
        providerThreadId: 'new-thread',
      });
      const [row] = await listEmailMessagesByThreadId({ threadId: thread?.id ?? '' });
      expect(row?.providerMessageId).toBe('new-message');
      expect(enqueuedJobs(EMAIL_CLASSIFY_JOB)).toHaveLength(1);
      expect(enqueuedJobs(EMAIL_CLASSIFY_JOB)[0]?.[1]).toEqual({
        accountId: account.id,
        messageId: row?.id,
      });
      const synced = await getEmailAccountById({ id: account.id });
      expect(synced?.syncCursor).toBe('cursor-2');
      expect(synced?.syncState).toBe('idle');
    });

    test('a message that is already indexed is not classified again', async () => {
      const { account } = await seedMailUser({ syncCursor: 'cursor-1' });
      const seeded = await seedEmailThreadWithMessage({
        accountId: account.id,
        providerThreadId: 'known-thread',
        providerMessageId: 'known-message',
      });
      const message = buildFakeMailMessage({
        id: seeded.providerMessageId,
        threadId: seeded.providerThreadId,
      });
      syncFromCursorMock.mockResolvedValueOnce({
        status: 'ok',
        changes: [{ type: 'added', message }],
        nextCursor: 'cursor-2',
      });

      await processEmailSyncJob(syncJob(account.id));

      expect(enqueuedJobs(EMAIL_CLASSIFY_JOB)).toHaveLength(0);
    });

    test.each(['sent', 'spam', 'trash'] as const)(
      '%s mail is stored but not classified',
      async (folder) => {
        const { account } = await seedMailUser({ syncCursor: 'cursor-1' });
        const message = buildFakeMailMessage({
          id: `m-${folder}`,
          threadId: `t-${folder}`,
          folder,
        });
        syncFromCursorMock.mockResolvedValueOnce({
          status: 'ok',
          changes: [{ type: 'added', message }],
          nextCursor: 'cursor-2',
        });

        await processEmailSyncJob(syncJob(account.id));

        const thread = await getEmailThreadByProviderThreadId({
          accountId: account.id,
          providerThreadId: `t-${folder}`,
        });
        const messages = await listEmailMessagesByThreadId({ threadId: thread?.id ?? '' });
        expect(messages).toHaveLength(1);
        expect(enqueuedJobs(EMAIL_CLASSIFY_JOB)).toHaveLength(0);
      },
    );

    test('draft messages are neither stored nor classified', async () => {
      const { account } = await seedMailUser({ syncCursor: 'cursor-1' });
      const message = buildFakeMailMessage({ id: 'm-draft', threadId: 't-draft', folder: 'draft' });
      syncFromCursorMock.mockResolvedValueOnce({
        status: 'ok',
        changes: [{ type: 'added', message }],
        nextCursor: 'cursor-2',
      });

      await processEmailSyncJob(syncJob(account.id));

      const thread = await getEmailThreadByProviderThreadId({
        accountId: account.id,
        providerThreadId: 't-draft',
      });
      expect(thread).toBeNull();
      expect(enqueuedJobs(EMAIL_CLASSIFY_JOB)).toHaveLength(0);
    });

    test('messages older than the classify window are stored but not classified', async () => {
      const { account } = await seedMailUser({ syncCursor: 'cursor-1' });
      const message = buildFakeMailMessage({
        id: 'm-old',
        threadId: 't-old',
        date: new Date(Date.now() - 3 * DAY_MS),
      });
      syncFromCursorMock.mockResolvedValueOnce({
        status: 'ok',
        changes: [{ type: 'added', message }],
        nextCursor: 'cursor-2',
      });

      await processEmailSyncJob(syncJob(account.id));

      const thread = await getEmailThreadByProviderThreadId({
        accountId: account.id,
        providerThreadId: 't-old',
      });
      expect(thread).not.toBeNull();
      expect(enqueuedJobs(EMAIL_CLASSIFY_JOB)).toHaveLength(0);
    });

    test('flagsChanged updates the indexed message and deleted removes it with its empty thread', async () => {
      const { account } = await seedMailUser({ syncCursor: 'cursor-1' });
      const flagged = await seedEmailThreadWithMessage({ accountId: account.id, isUnread: true });
      const removed = await seedEmailThreadWithMessage({ accountId: account.id });
      syncFromCursorMock.mockResolvedValueOnce({
        status: 'ok',
        changes: [
          {
            type: 'flagsChanged',
            messageId: flagged.providerMessageId,
            threadId: flagged.providerThreadId,
            labelIds: ['INBOX', 'STARRED'],
            folder: 'inbox',
            unread: false,
            starred: true,
          },
          {
            type: 'deleted',
            messageId: removed.providerMessageId,
            threadId: removed.providerThreadId,
          },
        ],
        nextCursor: 'cursor-2',
      });

      await processEmailSyncJob(syncJob(account.id));

      const flaggedRow = await getEmailMessageById({ id: flagged.messageId });
      expect(flaggedRow?.isUnread).toBe(false);
      expect(flaggedRow?.isStarred).toBe(true);
      expect(await getEmailMessageById({ id: removed.messageId })).toBeNull();
      const removedThread = await getEmailThreadByProviderThreadId({
        accountId: account.id,
        providerThreadId: removed.providerThreadId,
      });
      expect(removedThread).toBeNull();
    });

    test('several flag changes in one sync each apply their own values', async () => {
      const { account } = await seedMailUser({ syncCursor: 'cursor-1' });
      const first = await seedEmailThreadWithMessage({ accountId: account.id, isUnread: true });
      const second = await seedEmailThreadWithMessage({
        accountId: account.id,
        isUnread: false,
        isStarred: true,
      });
      const third = await seedEmailThreadWithMessage({ accountId: account.id });
      syncFromCursorMock.mockResolvedValueOnce({
        status: 'ok',
        changes: [
          {
            type: 'flagsChanged',
            messageId: first.providerMessageId,
            threadId: first.providerThreadId,
            labelIds: ['INBOX', 'STARRED'],
            folder: 'inbox',
            unread: false,
            starred: true,
          },
          {
            type: 'flagsChanged',
            messageId: second.providerMessageId,
            threadId: second.providerThreadId,
            labelIds: ['TRASH'],
            folder: 'trash',
            unread: true,
            starred: false,
          },
          {
            type: 'flagsChanged',
            messageId: 'never-indexed-message',
            threadId: 'never-indexed-thread',
            labelIds: ['INBOX'],
            folder: 'inbox',
            unread: false,
            starred: false,
          },
        ],
        nextCursor: 'cursor-2',
      });

      await processEmailSyncJob(syncJob(account.id));

      const firstRow = await getEmailMessageById({ id: first.messageId });
      expect(firstRow?.isUnread).toBe(false);
      expect(firstRow?.isStarred).toBe(true);
      expect(firstRow?.folder).toBe('inbox');
      expect(firstRow?.labelIds).toEqual(['INBOX', 'STARRED']);
      const secondRow = await getEmailMessageById({ id: second.messageId });
      expect(secondRow?.isUnread).toBe(true);
      expect(secondRow?.isStarred).toBe(false);
      expect(secondRow?.folder).toBe('trash');
      expect(secondRow?.labelIds).toEqual(['TRASH']);
      const thirdRow = await getEmailMessageById({ id: third.messageId });
      expect(thirdRow?.isUnread).toBe(true);
      expect(thirdRow?.folder).toBe('inbox');
    });

    test('deleting the last message of a thread drops the thread, a thread with messages left stays', async () => {
      const { account } = await seedMailUser({ syncCursor: 'cursor-1' });
      const emptied = await seedEmailThreadWithMessage({ accountId: account.id });
      const partlyDeleted = await seedEmailThreadWithMessage({ accountId: account.id });
      const survivor = await seedEmailThreadWithMessage({
        accountId: account.id,
        providerThreadId: partlyDeleted.providerThreadId,
      });
      syncFromCursorMock.mockResolvedValueOnce({
        status: 'ok',
        changes: [
          {
            type: 'deleted',
            messageId: emptied.providerMessageId,
            threadId: emptied.providerThreadId,
          },
          {
            type: 'deleted',
            messageId: partlyDeleted.providerMessageId,
            threadId: partlyDeleted.providerThreadId,
          },
        ],
        nextCursor: 'cursor-2',
      });

      await processEmailSyncJob(syncJob(account.id));

      expect(
        await getEmailThreadByProviderThreadId({
          accountId: account.id,
          providerThreadId: emptied.providerThreadId,
        }),
      ).toBeNull();
      const keptThread = await getEmailThreadByProviderThreadId({
        accountId: account.id,
        providerThreadId: partlyDeleted.providerThreadId,
      });
      expect(keptThread).not.toBeNull();
      const remaining = await listEmailMessagesByThreadId({ threadId: keptThread?.id ?? '' });
      expect(remaining.map((message) => message.id)).toEqual([survivor.messageId]);
    });

    test('an expired cursor falls back to a full reseed with a fresh cursor', async () => {
      const { account } = await seedMailUser({ syncCursor: 'stale-cursor' });
      syncFromCursorMock.mockResolvedValueOnce({ status: 'cursorExpired' });
      listRecentInboxThreadIdsMock.mockResolvedValueOnce(['reseed-thread']);
      fetchThreadMock.mockResolvedValueOnce(
        buildFakeMailThread({
          id: 'reseed-thread',
          messages: [buildFakeMailMessage({ id: 'reseed-message', threadId: 'reseed-thread' })],
        }),
      );

      await processEmailSyncJob(syncJob(account.id));

      const thread = await getEmailThreadByProviderThreadId({
        accountId: account.id,
        providerThreadId: 'reseed-thread',
      });
      expect(thread).not.toBeNull();
      expect(enqueuedJobs(EMAIL_CLASSIFY_JOB)).toHaveLength(0);
      const synced = await getEmailAccountById({ id: account.id });
      expect(synced?.syncCursor).toBe('history-cursor-0');
    });
  });

  describe('conversation row', () => {
    const anna = { name: 'Anna', address: 'anna@example.test' };
    const ben = { name: 'Ben', address: 'ben@example.test' };
    const cleo = { name: 'Cleo', address: 'cleo@example.test' };
    const first = buildFakeMailMessage({
      id: 'first',
      threadId: 'talk',
      from: anna,
      to: [ben, cleo],
      subject: 'First subject',
      snippet: 'First text',
      date: new Date('2026-12-01T08:00:00Z'),
    });
    const second = buildFakeMailMessage({
      id: 'second',
      threadId: 'talk',
      from: ben,
      to: [anna],
      subject: 'Second subject',
      snippet: 'Second text',
      date: new Date('2026-12-01T09:00:00Z'),
    });

    async function syncChanges(accountId: string, changes: MailSyncChange[]) {
      syncFromCursorMock.mockResolvedValueOnce({ status: 'ok', changes, nextCursor: 'next' });
      await processEmailSyncJob(syncJob(accountId));
    }

    function getTalk(accountId: string) {
      return getEmailThreadByProviderThreadId({ accountId, providerThreadId: 'talk' });
    }

    test('keeps the data of the newest message when an older one changes', async () => {
      const { account } = await seedMailUser({ syncCursor: 'cursor-1' });
      await syncChanges(account.id, [
        { type: 'added', message: first },
        { type: 'added', message: second },
      ]);

      await syncChanges(account.id, [{ type: 'added', message: { ...first, unread: false } }]);

      const talk = await getTalk(account.id);
      expect(talk?.subject).toBe('Second subject');
      expect(talk?.snippet).toBe('Second text');
      expect(talk?.lastMessageAt).toEqual(second.date);
    });

    test('keeps everyone who took part, the newest sender first', async () => {
      const { account } = await seedMailUser({ syncCursor: 'cursor-1' });
      await syncChanges(account.id, [{ type: 'added', message: first }]);

      await syncChanges(account.id, [{ type: 'added', message: second }]);

      const talk = await getTalk(account.id);
      expect(talk?.participants.map((participant) => participant.name)).toEqual([
        'Ben',
        'Anna',
        'Cleo',
      ]);
    });

    test('shows the newest message that is left after a delete', async () => {
      const { account } = await seedMailUser({ syncCursor: 'cursor-1' });
      await syncChanges(account.id, [
        { type: 'added', message: first },
        { type: 'added', message: second },
      ]);

      await syncChanges(account.id, [{ type: 'deleted', messageId: 'second', threadId: '' }]);

      const talk = await getTalk(account.id);
      expect(talk?.subject).toBe('First subject');
      expect(talk?.snippet).toBe('First text');
      expect(talk?.lastMessageAt).toEqual(first.date);
    });

    test('the first import ignores a newer draft', async () => {
      const { account } = await seedMailUser();
      const draft = buildFakeMailMessage({
        ...second,
        id: 'draft',
        folder: 'draft',
        snippet: 'Draft text',
      });
      listRecentInboxThreadIdsMock.mockResolvedValueOnce(['talk']);
      fetchThreadMock.mockResolvedValueOnce(
        buildFakeMailThread({ id: 'talk', messages: [first, draft] }),
      );

      await processEmailSyncJob(syncJob(account.id));

      const talk = await getTalk(account.id);
      expect(talk?.snippet).toBe('First text');
      expect(talk?.lastMessageAt).toEqual(first.date);
    });

    test('a message without a sender adds no participant', async () => {
      const { account } = await seedMailUser({ syncCursor: 'cursor-1' });

      await syncChanges(account.id, [
        { type: 'added', message: { ...first, from: null, to: [ben] } },
      ]);

      const talk = await getTalk(account.id);
      expect(talk?.participants).toEqual([{ name: 'Ben', email: 'ben@example.test' }]);
    });
  });

  describe('draft reconciliation', () => {
    test('an html-only draft is stored as readable text without hidden or head content', async () => {
      const { account } = await seedMailUser({ syncCursor: 'cursor-1' });
      const draft = buildFakeMailDraft({
        id: 'draft-2',
        threadId: 'draft-thread-2',
        body: {
          text: '',
          html: '<head><style>.x{color:red}</style><title>T</title></head><p style="display:none">preheader</p><p>Hello <b>there</b></p>',
          attachments: [],
        },
      });
      syncFromCursorMock.mockResolvedValueOnce({
        status: 'ok',
        changes: [],
        nextCursor: 'cursor-2',
      });
      listDraftsMock.mockResolvedValueOnce([draft]);
      getDraftMock.mockResolvedValueOnce(draft);

      await processEmailSyncJob(syncJob(account.id));

      const stored = await getEmailDraftByProviderDraftId({
        providerDraftId: 'draft-2',
        accountId: account.id,
      });
      expect(stored?.content).toBe('Hello **there**');
    });
  });

  describe('failures', () => {
    test('a provider auth error flags reauth_required and rethrows', async () => {
      const { account } = await seedMailUser({ syncCursor: 'cursor-1' });
      syncFromCursorMock.mockRejectedValueOnce(
        new VendorApiError({ vendor: 'Gmail', status: 401 }),
      );

      await expect(processEmailSyncJob(syncJob(account.id))).rejects.toThrow('Gmail API error 401');

      const synced = await getEmailAccountById({ id: account.id });
      expect(synced?.syncState).toBe('reauth_required');
      expect(synced?.syncCursor).toBe('cursor-1');
    });

    test('any other provider error flags error and rethrows so BullMQ retries', async () => {
      const { account } = await seedMailUser({ syncCursor: 'cursor-1' });
      syncFromCursorMock.mockRejectedValueOnce(
        new VendorApiError({ vendor: 'Gmail', status: 503 }),
      );

      await expect(processEmailSyncJob(syncJob(account.id))).rejects.toThrow('Gmail API error 503');

      const synced = await getEmailAccountById({ id: account.id });
      expect(synced?.syncState).toBe('error');
    });
  });
});
