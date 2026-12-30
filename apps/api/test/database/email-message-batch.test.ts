import { resetProviderMocks, seedAuthenticatedUser, truncateAllTables } from '@repo/testing';
import type { NewEmailThreadMessage } from '@repo/database';
import {
  createEmailCategory,
  getEmailMessageBody,
  getEmailThreadByProviderThreadId,
  saveEmailThreadMessages,
  setEmailMessageCategory,
  upsertEmailMessageBodies,
} from '@repo/database';
import { beforeEach, describe, expect, test } from 'bun:test';
import { seedConnectedGmailAccount } from '../email/support/email-fixtures';
import { resetEmailQueueMock } from '../email/support/email-queue.mock';

beforeEach(async () => {
  await truncateAllTables();
  resetProviderMocks();
  resetEmailQueueMock();
});

async function seedAccount() {
  const { userId, cookieHeader } = await seedAuthenticatedUser();
  const { accountId } = await seedConnectedGmailAccount({ userId, cookieHeader });
  return accountId;
}

async function saveMessages(accountId: string, messages: NewEmailThreadMessage[]) {
  const saved = await saveEmailThreadMessages({
    accountId,
    providerThreadId: 'provider-thread-batch',
    messages,
  });
  return saved.messages;
}

function buildMessage(
  providerMessageId: string,
  overrides: Partial<NewEmailThreadMessage> = {},
): NewEmailThreadMessage {
  return {
    providerMessageId,
    from: { name: 'Sender', email: 'sender@example.test' },
    to: [],
    cc: [],
    subject: 'Subject',
    snippet: 'Snippet',
    sentAt: new Date(),
    isUnread: true,
    isStarred: false,
    folder: 'inbox',
    labelIds: ['INBOX'],
    ...overrides,
  };
}

describe('saveEmailThreadMessages', () => {
  test('inserts every message and maps rows by providerMessageId', async () => {
    const accountId = await seedAccount();

    const rows = await saveMessages(accountId, [
      buildMessage('m-1', { subject: 'One' }),
      buildMessage('m-2', { subject: 'Two' }),
      buildMessage('m-3', { subject: 'Three' }),
    ]);

    const subjectByProviderId = new Map(rows.map((row) => [row.providerMessageId, row.subject]));
    expect(rows).toHaveLength(3);
    expect(subjectByProviderId.get('m-1')).toBe('One');
    expect(subjectByProviderId.get('m-2')).toBe('Two');
    expect(subjectByProviderId.get('m-3')).toBe('Three');
  });

  test('updates an existing message on conflict and keeps its id and category', async () => {
    const accountId = await seedAccount();
    const [existing] = await saveMessages(accountId, [buildMessage('m-1')]);
    if (!existing) throw new Error('seed failed');
    const category = await createEmailCategory({
      accountId,
      name: 'Invoices',
      description: 'Invoices',
      color: 'blue',
    });
    await setEmailMessageCategory({ id: existing.id, categoryId: category.id });

    const [updated] = await saveMessages(accountId, [
      buildMessage('m-1', {
        subject: 'Changed',
        isUnread: false,
        isStarred: true,
        folder: 'archive',
        labelIds: ['STARRED'],
      }),
    ]);

    expect(updated?.id).toBe(existing.id);
    expect(updated?.categoryId).toBe(category.id);
    expect(updated?.subject).toBe('Changed');
    expect(updated?.isUnread).toBe(false);
    expect(updated?.isStarred).toBe(true);
    expect(updated?.folder).toBe('archive');
    expect(updated?.labelIds).toEqual(['STARRED']);
  });

  test('keeps the last occurrence when a batch repeats a message', async () => {
    const accountId = await seedAccount();

    const rows = await saveMessages(accountId, [
      buildMessage('m-1', { subject: 'First' }),
      buildMessage('m-2', { subject: 'Other' }),
      buildMessage('m-1', { subject: 'Last' }),
    ]);

    expect(rows).toHaveLength(2);
    expect(rows.find((row) => row.providerMessageId === 'm-1')?.subject).toBe('Last');
  });

  test('writes batches larger than one chunk', async () => {
    const accountId = await seedAccount();
    const messages = Array.from({ length: 501 }, (_, index) => buildMessage(`m-${index}`));

    const rows = await saveMessages(accountId, messages);

    expect(rows).toHaveLength(501);
    expect(new Set(rows.map((row) => row.providerMessageId)).size).toBe(501);
  });

  test('parallel saves to one thread keep the participants of both', async () => {
    const accountId = await seedAccount();

    await Promise.all(
      ['anna', 'ben', 'cleo', 'dora'].map((name) =>
        saveMessages(accountId, [
          buildMessage(`m-${name}`, { from: { name, email: `${name}@example.test` } }),
        ]),
      ),
    );

    const thread = await getEmailThreadByProviderThreadId({
      accountId,
      providerThreadId: 'provider-thread-batch',
    });
    expect(thread?.participants.map((participant) => participant.name).toSorted()).toEqual([
      'anna',
      'ben',
      'cleo',
      'dora',
    ]);
  });
});

describe('upsertEmailMessageBodies', () => {
  test('returns an empty list for empty input', async () => {
    expect(await upsertEmailMessageBodies([])).toEqual([]);
  });

  test('inserts bodies and updates them on conflict', async () => {
    const accountId = await seedAccount();
    const [first, second] = await saveMessages(accountId, [
      buildMessage('m-1'),
      buildMessage('m-2'),
    ]);
    if (!first || !second) throw new Error('seed failed');

    await upsertEmailMessageBodies([
      { messageId: first.id, textBody: 'one', htmlBody: '<p>one</p>' },
      { messageId: second.id, textBody: 'two', htmlBody: null },
    ]);
    await upsertEmailMessageBodies([{ messageId: first.id, textBody: 'one v2', htmlBody: null }]);

    expect((await getEmailMessageBody({ messageId: first.id }))?.textBody).toBe('one v2');
    expect((await getEmailMessageBody({ messageId: first.id }))?.htmlBody).toBeNull();
    expect((await getEmailMessageBody({ messageId: second.id }))?.textBody).toBe('two');
  });

  test('keeps the last occurrence when a batch repeats a message', async () => {
    const accountId = await seedAccount();
    const [message] = await saveMessages(accountId, [buildMessage('m-1')]);
    if (!message) throw new Error('seed failed');

    const rows = await upsertEmailMessageBodies([
      { messageId: message.id, textBody: 'first', htmlBody: null },
      { messageId: message.id, textBody: 'last', htmlBody: null },
    ]);

    expect(rows).toHaveLength(1);
    expect(rows[0]?.textBody).toBe('last');
  });

  test('writes batches larger than one chunk', async () => {
    const accountId = await seedAccount();
    const messages = await saveMessages(
      accountId,
      Array.from({ length: 501 }, (_, index) => buildMessage(`m-${index}`)),
    );

    const rows = await upsertEmailMessageBodies(
      messages.map((message) => ({ messageId: message.id, textBody: 'x', htmlBody: null })),
    );

    expect(rows).toHaveLength(501);
  });
});
