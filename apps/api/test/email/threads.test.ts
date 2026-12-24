import {
  buildFakeMailMessage,
  buildFakeMailThread,
  fetchThreadMock,
  resetProviderMocks,
  seedAuthenticatedUser,
  seedEmailThreadWithMessage,
  setReadMock,
  truncateAllTables,
} from '@repo/testing';
import { getEmailMessageBody, getEmailMessageById } from '@repo/database';
import { beforeEach, describe, expect, test } from 'bun:test';
import { StatusCodes } from 'http-status-codes';
import * as z from 'zod';
import { app } from '../../src/app';
import { seedConnectedGmailAccount } from './support/email-fixtures';
import { resetEmailQueueMock } from './support/email-queue.mock';

// Thread listing/detail: lists come from the local index, detail serves
// stored bodies and fetches + persists missing ones live. Folder derivation, category/label filters, and pagination
// all live in listEmailThreadsForUser/listEmailThreads (email.service.ts /
// email-thread.repo.ts); this file drives them through the real index
// rather than re-deriving expected SQL, by seeding threads/messages
// directly (test/email/support/email-fixtures.ts's
// seedEmailThreadWithMessage, modeling what the sync poller would write).

beforeEach(async () => {
  await truncateAllTables();
  resetProviderMocks();
  resetEmailQueueMock();
});

async function connectAccount() {
  const { userId, cookieHeader } = await seedAuthenticatedUser();
  const { accountId } = await seedConnectedGmailAccount({ userId, cookieHeader });
  return { userId, cookieHeader, accountId };
}

const threadSummarySchema = z.object({
  id: z.string(),
  subject: z.string().nullable(),
  labelIds: z.array(z.string()),
  isStarred: z.boolean(),
  isUnread: z.boolean(),
});
const listResponseSchema = z.object({
  threads: z.array(threadSummarySchema),
  hasMore: z.boolean(),
});

async function listThreads(cookieHeader: string, query: string) {
  const response = await app.request(`/email/thread?${query}`, {
    headers: { cookie: cookieHeader },
  });
  return { status: response.status, body: listResponseSchema.parse(await response.json()) };
}

describe('GET /email/thread (folders)', () => {
  test('inbox: folder inbox, excludes trash/spam/draft', async () => {
    const { cookieHeader, accountId } = await connectAccount();
    const inbox = await seedEmailThreadWithMessage({ accountId, folder: 'inbox' });
    await seedEmailThreadWithMessage({ accountId, folder: 'trash' });
    await seedEmailThreadWithMessage({ accountId, folder: 'spam' });
    await seedEmailThreadWithMessage({ accountId, folder: 'draft' });

    const { body } = await listThreads(cookieHeader, 'folder=inbox');

    expect(body.threads.map((t) => t.id)).toEqual([inbox.thread.id]);
  });

  test('starred: any message starred', async () => {
    const { cookieHeader, accountId } = await connectAccount();
    const starred = await seedEmailThreadWithMessage({
      accountId,
      isStarred: true,
      folder: 'inbox',
    });
    await seedEmailThreadWithMessage({ accountId, isStarred: false, folder: 'inbox' });

    const { body } = await listThreads(cookieHeader, 'folder=starred');

    expect(body.threads.map((t) => t.id)).toEqual([starred.thread.id]);
  });

  test('sent: folder sent', async () => {
    const { cookieHeader, accountId } = await connectAccount();
    const sent = await seedEmailThreadWithMessage({ accountId, folder: 'sent' });
    await seedEmailThreadWithMessage({ accountId, folder: 'inbox' });

    const { body } = await listThreads(cookieHeader, 'folder=sent');

    expect(body.threads.map((t) => t.id)).toEqual([sent.thread.id]);
  });

  test('trash: folder trash', async () => {
    const { cookieHeader, accountId } = await connectAccount();
    const trashed = await seedEmailThreadWithMessage({ accountId, folder: 'trash' });
    await seedEmailThreadWithMessage({ accountId, folder: 'inbox' });

    const { body } = await listThreads(cookieHeader, 'folder=trashed');

    expect(body.threads.map((t) => t.id)).toEqual([trashed.thread.id]);
  });

  test('archived: folder archive, excludes inbox/trash/spam/draft', async () => {
    const { cookieHeader, accountId } = await connectAccount();
    const archived = await seedEmailThreadWithMessage({ accountId, folder: 'archive' });
    await seedEmailThreadWithMessage({ accountId, folder: 'inbox' });
    await seedEmailThreadWithMessage({ accountId, folder: 'trash' });
    await seedEmailThreadWithMessage({ accountId, folder: 'spam' });
    await seedEmailThreadWithMessage({ accountId, folder: 'draft' });

    const { body } = await listThreads(cookieHeader, 'folder=archived');

    expect(body.threads.map((t) => t.id)).toEqual([archived.thread.id]);
  });

  // Behavior change: the old label-based "archived = lacks INBOX" derivation also matched sent mail.
  test('archived no longer includes sent mail', async () => {
    const { cookieHeader, accountId } = await connectAccount();
    const archived = await seedEmailThreadWithMessage({ accountId, folder: 'archive' });
    await seedEmailThreadWithMessage({ accountId, folder: 'sent' });

    const { body } = await listThreads(cookieHeader, 'folder=archived');

    expect(body.threads.map((t) => t.id)).toEqual([archived.thread.id]);
  });
});

describe('GET /email/thread (filters)', () => {
  test('categoryId filters to threads with a matching message', async () => {
    const { cookieHeader, accountId } = await connectAccount();
    const categoryResponse = await app.request('/email/category', {
      method: 'POST',
      headers: { cookie: cookieHeader, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Invoices', color: '#00ff00' }),
    });
    const { category } = z
      .object({ category: z.object({ id: z.string() }) })
      .parse(await categoryResponse.json());
    const matching = await seedEmailThreadWithMessage({ accountId, categoryId: category.id });
    await seedEmailThreadWithMessage({ accountId });

    const { body } = await listThreads(cookieHeader, `categoryId=${category.id}`);

    expect(body.threads.map((t) => t.id)).toEqual([matching.thread.id]);
  });

  // A category view with no folder must still hide
  // trash/spam, even though the trashed message still carries the matching
  // category (Gmail moves-to-trash without clearing classification).
  test('categoryId excludes a trashed thread even though it still matches the category', async () => {
    const { cookieHeader, accountId } = await connectAccount();
    const categoryResponse = await app.request('/email/category', {
      method: 'POST',
      headers: { cookie: cookieHeader, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Invoices', color: '#00ff00' }),
    });
    const { category } = z
      .object({ category: z.object({ id: z.string() }) })
      .parse(await categoryResponse.json());
    const matching = await seedEmailThreadWithMessage({ accountId, categoryId: category.id });
    await seedEmailThreadWithMessage({
      accountId,
      categoryId: category.id,
      folder: 'trash',
    });

    const { body } = await listThreads(cookieHeader, `categoryId=${category.id}`);

    expect(body.threads.map((t) => t.id)).toEqual([matching.thread.id]);
  });

  test('labelId filters to threads with a matching message label', async () => {
    const { cookieHeader, accountId } = await connectAccount();
    const matching = await seedEmailThreadWithMessage({
      accountId,
      labelIds: ['INBOX', 'IMPORTANT'],
    });
    await seedEmailThreadWithMessage({ accountId, labelIds: ['INBOX'] });

    const { body } = await listThreads(cookieHeader, 'labelId=IMPORTANT');

    expect(body.threads.map((t) => t.id)).toEqual([matching.thread.id]);
  });

  // Same leak as the categoryId case above, through the label chip filter instead.
  test('labelId excludes a trashed thread even though it still carries the label', async () => {
    const { cookieHeader, accountId } = await connectAccount();
    const matching = await seedEmailThreadWithMessage({
      accountId,
      labelIds: ['INBOX', 'IMPORTANT'],
    });
    await seedEmailThreadWithMessage({ accountId, labelIds: ['IMPORTANT'], folder: 'trash' });

    const { body } = await listThreads(cookieHeader, 'labelId=IMPORTANT');

    expect(body.threads.map((t) => t.id)).toEqual([matching.thread.id]);
  });

  // No folder, no category, no label - the plain
  // "list everything" view must not surface trash either.
  test('no filter at all still excludes trash/spam', async () => {
    const { cookieHeader, accountId } = await connectAccount();
    const inbox = await seedEmailThreadWithMessage({ accountId, folder: 'inbox' });
    await seedEmailThreadWithMessage({ accountId, folder: 'trash' });
    await seedEmailThreadWithMessage({ accountId, folder: 'spam' });

    const { body } = await listThreads(cookieHeader, '');

    expect(body.threads.map((t) => t.id)).toEqual([inbox.thread.id]);
  });

  // "Trashed" is the one view that must still show
  // trash - the fix must not exclude it there too.
  test('trashed folder still shows trash even with a category filter applied', async () => {
    const { cookieHeader, accountId } = await connectAccount();
    const categoryResponse = await app.request('/email/category', {
      method: 'POST',
      headers: { cookie: cookieHeader, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Invoices', color: '#00ff00' }),
    });
    const { category } = z
      .object({ category: z.object({ id: z.string() }) })
      .parse(await categoryResponse.json());
    const trashed = await seedEmailThreadWithMessage({
      accountId,
      categoryId: category.id,
      folder: 'trash',
    });

    const { body } = await listThreads(cookieHeader, `folder=trashed&categoryId=${category.id}`);

    expect(body.threads.map((t) => t.id)).toEqual([trashed.thread.id]);
  });
});

describe('GET /email/thread (summary aggregates)', () => {
  const participantSchema = z.strictObject({ name: z.string().nullable(), email: z.string() });
  const fullSummarySchema = z.strictObject({
    id: z.string(),
    subject: z.string().nullable(),
    snippet: z.string().nullable(),
    lastMessageAt: z.string().nullable(),
    participants: z.array(participantSchema),
    labelIds: z.array(z.string()),
    categoryId: z.string().nullable(),
    isUnread: z.boolean(),
    isStarred: z.boolean(),
    messageCount: z.number(),
  });
  const fullListSchema = z.strictObject({
    threads: z.array(fullSummarySchema),
    hasMore: z.boolean(),
  });

  test('aggregates unread, starred, labels, category and count per thread', async () => {
    const { cookieHeader, accountId } = await connectAccount();
    const categoryResponse = await app.request('/email/category', {
      method: 'POST',
      headers: { cookie: cookieHeader, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Invoices', color: '#00ff00' }),
    });
    const { category } = z
      .object({ category: z.object({ id: z.string() }) })
      .parse(await categoryResponse.json());
    const base = Date.now();
    const multi = await seedEmailThreadWithMessage({
      accountId,
      providerThreadId: 'multi',
      labelIds: ['INBOX', 'IMPORTANT'],
      isUnread: false,
      isStarred: true,
      categoryId: category.id,
      sentAt: new Date(base - 3000),
    });
    await seedEmailThreadWithMessage({
      accountId,
      providerThreadId: 'multi',
      labelIds: ['INBOX', 'UNREAD'],
      isUnread: true,
      isStarred: false,
      sentAt: new Date(base - 2000),
    });
    const single = await seedEmailThreadWithMessage({
      accountId,
      providerThreadId: 'single',
      labelIds: ['INBOX'],
      isUnread: false,
      isStarred: false,
      sentAt: new Date(base - 1000),
    });

    const response = await app.request('/email/thread', { headers: { cookie: cookieHeader } });
    const body = fullListSchema.parse(await response.json());

    const byId = new Map(body.threads.map((thread) => [thread.id, thread]));
    const multiSummary = byId.get(multi.thread.id);
    expect(multiSummary?.messageCount).toBe(2);
    expect(multiSummary?.isUnread).toBe(true);
    expect(multiSummary?.isStarred).toBe(true);
    expect(multiSummary?.categoryId).toBe(category.id);
    expect([...(multiSummary?.labelIds ?? [])].sort()).toEqual(['IMPORTANT', 'INBOX', 'UNREAD']);
    const singleSummary = byId.get(single.thread.id);
    expect(singleSummary?.messageCount).toBe(1);
    expect(singleSummary?.isUnread).toBe(false);
    expect(singleSummary?.isStarred).toBe(false);
    expect(singleSummary?.categoryId).toBeNull();
    expect(singleSummary?.labelIds).toEqual(['INBOX']);
  });
});

describe('GET /email/thread (pagination)', () => {
  test('hasMore reflects whether another page exists', async () => {
    const { cookieHeader, accountId } = await connectAccount();
    const base = Date.now();
    const oldest = await seedEmailThreadWithMessage({ accountId, sentAt: new Date(base) });
    const middle = await seedEmailThreadWithMessage({ accountId, sentAt: new Date(base + 1000) });
    const newest = await seedEmailThreadWithMessage({ accountId, sentAt: new Date(base + 2000) });

    const page1 = await listThreads(cookieHeader, 'limit=2&page=1');
    expect(page1.body.threads.map((t) => t.id)).toEqual([newest.thread.id, middle.thread.id]);
    expect(page1.body.hasMore).toBe(true);

    const page2 = await listThreads(cookieHeader, 'limit=2&page=2');
    expect(page2.body.threads.map((t) => t.id)).toEqual([oldest.thread.id]);
    expect(page2.body.hasMore).toBe(false);
  });
});

describe('GET /email/thread/:threadId', () => {
  test("404s for a thread outside the caller's account", async () => {
    const { cookieHeader } = await connectAccount();

    const response = await app.request('/email/thread/019fb2d8-0000-7000-8000-000000000000', {
      headers: { cookie: cookieHeader },
    });

    expect(response.status).toBe(StatusCodes.NOT_FOUND);
  });

  test('returns the snippet of each message', async () => {
    const { cookieHeader, accountId } = await connectAccount();
    const first = await seedEmailThreadWithMessage({
      accountId,
      snippet: 'First snippet',
      sentAt: new Date('2026-01-01T10:00:00.000Z'),
    });
    await seedEmailThreadWithMessage({
      accountId,
      providerThreadId: first.providerThreadId,
      snippet: 'Second snippet',
      sentAt: new Date('2026-01-01T11:00:00.000Z'),
    });

    const response = await app.request(`/email/thread/${first.thread.id}`, {
      headers: { cookie: cookieHeader },
    });

    const participantSchema = z.strictObject({ name: z.string().nullable(), email: z.string() });
    const messageSchema = z.strictObject({
      id: z.string(),
      from: participantSchema,
      to: z.array(participantSchema),
      cc: z.array(participantSchema),
      subject: z.string().nullable(),
      snippet: z.string().nullable(),
      sentAt: z.string(),
      isUnread: z.boolean(),
      isStarred: z.boolean(),
      labelIds: z.array(z.string()),
      categoryId: z.string().nullable(),
      needsReply: z.boolean(),
      body: z.strictObject({ text: z.string().nullable(), html: z.string().nullable() }),
    });
    const body = z.object({ messages: z.array(messageSchema) }).parse(await response.json());
    expect(body.messages.map((message) => message.snippet)).toEqual([
      'First snippet',
      'Second snippet',
    ]);
  });

  test('serves an already-persisted body straight from the DB, no provider call', async () => {
    const { cookieHeader, accountId } = await connectAccount();
    const seeded = await seedEmailThreadWithMessage({
      accountId,
      textBody: 'Already stored text.',
      withBody: true,
    });

    const response = await app.request(`/email/thread/${seeded.thread.id}`, {
      headers: { cookie: cookieHeader },
    });

    expect(response.status).toBe(StatusCodes.OK);
    const body = z
      .object({
        messages: z.array(z.object({ body: z.object({ text: z.string().nullable() }) })),
      })
      .parse(await response.json());
    expect(body.messages[0]?.body.text).toBe('Already stored text.');
    expect(fetchThreadMock).not.toHaveBeenCalled();
  });

  test('lazily fetches and persists a missing body, then serves the second request from the DB', async () => {
    const { cookieHeader, accountId } = await connectAccount();
    const seeded = await seedEmailThreadWithMessage({ accountId, withBody: false });

    fetchThreadMock.mockImplementationOnce(() =>
      Promise.resolve(
        buildFakeMailThread({
          id: seeded.providerThreadId,
          messages: [
            buildFakeMailMessage({
              id: seeded.providerMessageId,
              threadId: seeded.providerThreadId,
              body: { text: 'Fresh content', html: '<p>Fresh content</p>', attachments: [] },
            }),
          ],
        }),
      ),
    );

    const first = await app.request(`/email/thread/${seeded.thread.id}`, {
      headers: { cookie: cookieHeader },
    });
    expect(first.status).toBe(StatusCodes.OK);
    const firstBody = z
      .object({
        messages: z.array(z.object({ body: z.object({ text: z.string().nullable() }) })),
      })
      .parse(await first.json());
    expect(firstBody.messages[0]?.body.text).toBe('Fresh content');
    expect(fetchThreadMock).toHaveBeenCalledTimes(1);

    const second = await app.request(`/email/thread/${seeded.thread.id}`, {
      headers: { cookie: cookieHeader },
    });
    expect(second.status).toBe(StatusCodes.OK);
    const secondBody = z
      .object({
        messages: z.array(z.object({ body: z.object({ text: z.string().nullable() }) })),
      })
      .parse(await second.json());
    expect(secondBody.messages[0]?.body.text).toBe('Fresh content');
    // Second request found the body already persisted - no second live fetch.
    expect(fetchThreadMock).toHaveBeenCalledTimes(1);
  });

  test('persists every missing body of a thread from one live fetch', async () => {
    const { cookieHeader, accountId } = await connectAccount();
    const first = await seedEmailThreadWithMessage({ accountId, withBody: false });
    const second = await seedEmailThreadWithMessage({
      accountId,
      providerThreadId: first.providerThreadId,
      withBody: false,
    });

    fetchThreadMock.mockImplementationOnce(() =>
      Promise.resolve(
        buildFakeMailThread({
          id: first.providerThreadId,
          messages: [
            buildFakeMailMessage({
              id: first.providerMessageId,
              threadId: first.providerThreadId,
              body: { text: 'First fresh', html: '<p>First fresh</p>', attachments: [] },
            }),
            buildFakeMailMessage({
              id: second.providerMessageId,
              threadId: first.providerThreadId,
              body: { text: 'Second fresh', html: null, attachments: [] },
            }),
          ],
        }),
      ),
    );

    const response = await app.request(`/email/thread/${first.thread.id}`, {
      headers: { cookie: cookieHeader },
    });

    expect(response.status).toBe(StatusCodes.OK);
    const firstStored = await getEmailMessageBody({ messageId: first.messageId });
    const secondStored = await getEmailMessageBody({ messageId: second.messageId });
    expect(firstStored?.textBody).toBe('First fresh');
    expect(firstStored?.htmlBody).toBe('<p>First fresh</p>');
    expect(secondStored?.textBody).toBe('Second fresh');
    expect(secondStored?.htmlBody).toBeNull();
    expect(fetchThreadMock).toHaveBeenCalledTimes(1);
  });
});

// GET must stay a pure, idempotent read. Marking a
// thread read on open was tried and reverted: it made an incidental refetch
// silently undo an explicit "mark unread" from the client. Marking read is
// the client's job, through the existing POST /email/thread/:threadId/read
// (see actions.test.ts).
describe('GET /email/thread/:threadId (read-only)', () => {
  test('opening a thread does not change isUnread or call the provider', async () => {
    const { cookieHeader, accountId } = await connectAccount();
    const seeded = await seedEmailThreadWithMessage({ accountId, isUnread: true });

    const response = await app.request(`/email/thread/${seeded.thread.id}`, {
      headers: { cookie: cookieHeader },
    });

    expect(response.status).toBe(StatusCodes.OK);
    expect(setReadMock).not.toHaveBeenCalled();

    const row = await getEmailMessageById({ id: seeded.messageId });
    expect(row?.isUnread).toBe(true);

    const body = z
      .object({
        thread: z.object({ isUnread: z.boolean() }),
        messages: z.array(z.object({ isUnread: z.boolean() })),
      })
      .parse(await response.json());
    expect(body.thread.isUnread).toBe(true);
    expect(body.messages[0]?.isUnread).toBe(true);
  });
});
