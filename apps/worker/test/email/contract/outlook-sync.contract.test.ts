import {
  getEmailAccountById,
  getEmailThreadByProviderThreadId,
  listEmailMessagesByThreadId,
} from '@repo/database';
import { EMAIL_SYNC_JOB } from '@repo/queue';
import {
  failVendorEndpoint,
  GRAPH_ATTACHMENT_SIZE_OVERHEAD,
  GRAPH_ENDPOINTS,
  GRAPH_MAILBOX,
  GRAPH_SYNC_STATE_NOT_FOUND_BODY,
  graphDeltaLink,
  graphDrafts,
  MAILBOX_NEW_MESSAGE,
  overrideVendorRoute,
  resetProviderMocks,
  truncateAllTables,
  useRealMailProviders,
  vendorJson,
  vendorRequestsTo,
} from '@repo/testing';
import { beforeEach, describe, expect, test } from 'bun:test';
import { processEmailSyncJob } from '../../../src/processors/email-sync.processor';
import { seedMailUser } from '../../support/email-fixtures';
import { buildJob } from '../../support/job';
import { runMailSyncContract } from '../../support/mail-sync-contract';

const SYNCED_FOLDERS = ['inbox', 'sentitems', 'deleteditems', 'junkemail', 'archive'] as const;

function cursorWithToken(token: string): string {
  const folders = Object.fromEntries(
    SYNCED_FOLDERS.map((name) => [name, graphDeltaLink(GRAPH_MAILBOX.folderIds[name], token)]),
  );
  return JSON.stringify({ v: 1, folders });
}

function hasDeltaToken(cursor: string | null, token: string): boolean {
  return cursor?.includes(`$deltatoken=${token}`) ?? false;
}

runMailSyncContract({
  name: 'Outlook (Microsoft Graph)',
  integrationId: 'outlook-mail',
  threadId: GRAPH_MAILBOX.conversationId,
  newMessageId: GRAPH_MAILBOX.newMessageId,
  initialCursor: cursorWithToken(GRAPH_MAILBOX.initialDeltaToken),
  isInitialCursor: (cursor) =>
    hasDeltaToken(cursor, GRAPH_MAILBOX.initialDeltaToken) &&
    !hasDeltaToken(cursor, GRAPH_MAILBOX.nextDeltaToken),
  isAdvancedCursor: (cursor) => hasDeltaToken(cursor, GRAPH_MAILBOX.nextDeltaToken),
  expireCursor: () =>
    failVendorEndpoint(GRAPH_ENDPOINTS.folderDelta, {
      status: 410,
      body: GRAPH_SYNC_STATE_NOT_FOUND_BODY,
      times: 1,
    }),
  rejectToken: () => failVendorEndpoint(GRAPH_ENDPOINTS.folder, { status: 401 }),
  draftId: GRAPH_MAILBOX.draftId,
  drafts: graphDrafts,
  attachmentSize: (content) => content.byteLength + GRAPH_ATTACHMENT_SIZE_OVERHEAD,
  // Only a full read lists a draft's attachments.
  countDraftReads: () =>
    vendorRequestsTo(GRAPH_ENDPOINTS.attachments).filter((request) =>
      request.url.pathname.includes(GRAPH_MAILBOX.draftId),
    ).length,
});

describe('Outlook delta items that carry only the changed fields', () => {
  beforeEach(async () => {
    await truncateAllTables();
    resetProviderMocks();
    useRealMailProviders();
  });

  function answerInboxDeltaWith(item: Record<string, unknown>): void {
    overrideVendorRoute({
      ...GRAPH_ENDPOINTS.folderDelta,
      respond: (_request, match) => {
        const folderId = match[1] ?? '';
        return vendorJson({
          value: folderId === GRAPH_MAILBOX.folderIds.inbox ? [item] : [],
          '@odata.deltaLink': graphDeltaLink(folderId, GRAPH_MAILBOX.nextDeltaToken),
        });
      },
    });
  }

  async function syncMailbox() {
    const { account } = await seedMailUser({
      integrationId: 'outlook-mail',
      syncCursor: cursorWithToken(GRAPH_MAILBOX.initialDeltaToken),
    });
    await processEmailSyncJob(buildJob({ name: EMAIL_SYNC_JOB, data: { accountId: account.id } }));

    const stored = await getEmailAccountById({ id: account.id });
    const thread = await getEmailThreadByProviderThreadId({
      accountId: account.id,
      providerThreadId: GRAPH_MAILBOX.conversationId,
    });
    const messages = thread ? await listEmailMessagesByThreadId({ threadId: thread.id }) : [];
    return { stored, messages };
  }

  test('the full message is read and stored', async () => {
    answerInboxDeltaWith({ id: GRAPH_MAILBOX.newMessageId, isRead: false });

    const { stored, messages } = await syncMailbox();

    expect(messages.map((message) => message.providerMessageId)).toEqual([
      GRAPH_MAILBOX.newMessageId,
    ]);
    expect(messages[0]?.subject).toBe(MAILBOX_NEW_MESSAGE.subject);
    expect(stored?.syncState).toBe('idle');
    expect(hasDeltaToken(stored?.syncCursor ?? null, GRAPH_MAILBOX.nextDeltaToken)).toBe(true);
  });

  test('a message deleted before it can be read does not block the sync', async () => {
    answerInboxDeltaWith({ id: 'fakeDeletedMessage', isRead: true });

    const { stored, messages } = await syncMailbox();

    expect(messages).toEqual([]);
    expect(stored?.syncState).toBe('idle');
    expect(hasDeltaToken(stored?.syncCursor ?? null, GRAPH_MAILBOX.nextDeltaToken)).toBe(true);
  });
});
