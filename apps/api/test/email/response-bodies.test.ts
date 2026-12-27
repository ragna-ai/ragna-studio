import {
  buildFakeMailMessage,
  fetchMessageMock,
  resetProviderMocks,
  seedAuthenticatedUser,
  seedEmailThreadWithMessage,
  setReadMock,
  truncateAllTables,
} from '@repo/testing';
import { upsertEmailMessageBody } from '@repo/database';
import { beforeEach, describe, expect, test } from 'bun:test';
import { StatusCodes } from 'http-status-codes';
import { app } from '../../src/app';
import {
  attachmentListResponseSchema,
  messageResponseSchema,
  threadActionResponseSchema,
} from './email-schemas';
import { seedConnectedGmailAccount } from './support/email-fixtures';
import { resetEmailQueueMock } from './support/email-queue.mock';

// Full response bodies of the message and thread actions and the attachment list.

beforeEach(async () => {
  await truncateAllTables();
  resetProviderMocks();
  resetEmailQueueMock();
});

async function seedMessageWithStoredBody() {
  const { userId, cookieHeader } = await seedAuthenticatedUser();
  const { accountId } = await seedConnectedGmailAccount({ userId, cookieHeader });
  const seeded = await seedEmailThreadWithMessage({ accountId });
  await upsertEmailMessageBody({ messageId: seeded.messageId, textBody: 'Body', htmlBody: null });
  return { cookieHeader, threadId: seeded.thread.id, messageId: seeded.messageId };
}

async function seedThreadWithStoredBodies() {
  const { userId, cookieHeader } = await seedAuthenticatedUser();
  const { accountId } = await seedConnectedGmailAccount({ userId, cookieHeader });
  const providerThreadId = 'provider-thread-two-messages';
  const first = await seedEmailThreadWithMessage({
    accountId,
    providerThreadId,
    sentAt: new Date('2026-01-01T10:00:00Z'),
  });
  const second = await seedEmailThreadWithMessage({
    accountId,
    providerThreadId,
    sentAt: new Date('2026-01-01T11:00:00Z'),
  });
  const messageIds = [first.messageId, second.messageId];
  for (const messageId of messageIds) {
    await upsertEmailMessageBody({ messageId, textBody: 'Body', htmlBody: null });
  }
  return { cookieHeader, threadId: first.thread.id, messageIds };
}

function postAction(path: string, cookieHeader: string, body: Record<string, boolean>) {
  return app.request(path, {
    method: 'POST',
    headers: { cookie: cookieHeader, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

const ACTIONS = [
  ['archive', { archived: true }],
  ['trash', { trashed: true }],
  ['star', { starred: true }],
  ['read', { read: true }],
] as const;

describe('message actions', () => {
  test.each(ACTIONS)('%s answers with the updated message row', async (action, body) => {
    const { cookieHeader, messageId } = await seedMessageWithStoredBody();

    const response = await postAction(`/email/message/${messageId}/${action}`, cookieHeader, body);

    expect(response.status).toBe(StatusCodes.OK);
    const { message } = messageResponseSchema.parse(await response.json());
    expect(message.id).toBe(messageId);
  });
});

describe('thread actions', () => {
  test.each(ACTIONS)('%s answers with the updated message rows', async (action, body) => {
    const { cookieHeader, threadId, messageId } = await seedMessageWithStoredBody();

    const response = await postAction(`/email/thread/${threadId}/${action}`, cookieHeader, body);

    expect(response.status).toBe(StatusCodes.OK);
    const { messages } = threadActionResponseSchema.parse(await response.json());
    expect(messages.map((message) => message.id)).toEqual([messageId]);
  });

  test('a failed provider call leaves that message unchanged and without a body', async () => {
    const { cookieHeader, threadId, messageIds } = await seedThreadWithStoredBodies();
    setReadMock.mockImplementationOnce(() => Promise.reject(new Error('unavailable')));

    const response = await postAction(`/email/thread/${threadId}/read`, cookieHeader, {
      read: true,
    });

    expect(response.status).toBe(StatusCodes.OK);
    const { messages } = threadActionResponseSchema.parse(await response.json());
    expect(messages.map((message) => message.id)).toEqual(messageIds);
    expect(messages.map((message) => message.isUnread)).toEqual([true, false]);
  });

  test('a failed flag update leaves the message unchanged and without a body', async () => {
    const { cookieHeader, threadId, messageId } = await seedMessageWithStoredBody();
    // Postgres rejects a NUL character in jsonb, so saving these labels fails.
    setReadMock.mockImplementationOnce((providerMessageId: string) =>
      Promise.resolve({
        messageId: providerMessageId,
        threadId: 'thread-default',
        labelIds: ['\u0000'],
        folder: 'inbox',
        unread: false,
        starred: false,
      }),
    );

    const response = await postAction(`/email/thread/${threadId}/read`, cookieHeader, {
      read: true,
    });

    expect(response.status).toBe(StatusCodes.OK);
    const { messages } = threadActionResponseSchema.parse(await response.json());
    expect(messages.map((message) => message.id)).toEqual([messageId]);
    expect(messages[0]?.isUnread).toBe(true);
  });
});

describe('GET /email/message/:messageId/attachments', () => {
  test('answers with the metadata of every attachment', async () => {
    const { cookieHeader, messageId } = await seedMessageWithStoredBody();
    const attachments = [
      {
        partId: 'part-1',
        attachmentId: 'att-1',
        filename: 'report.pdf',
        mimeType: 'application/pdf',
        size: 3,
        inline: false,
      },
      {
        partId: 'part-2',
        attachmentId: 'att-2',
        filename: 'logo.png',
        mimeType: 'image/png',
        size: 4,
        contentId: 'logo',
        inline: true,
      },
    ];
    fetchMessageMock.mockImplementationOnce((providerMessageId: string) =>
      Promise.resolve(
        buildFakeMailMessage({
          id: providerMessageId,
          body: { text: 'Body', html: null, attachments },
        }),
      ),
    );

    const response = await app.request(`/email/message/${messageId}/attachments`, {
      headers: { cookie: cookieHeader },
    });

    expect(response.status).toBe(StatusCodes.OK);
    const body = attachmentListResponseSchema.parse(await response.json());
    expect(body.attachments).toEqual(attachments);
  });
});
