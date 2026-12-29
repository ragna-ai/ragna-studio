import {
  buildFakeMailMessage,
  createDraftMock,
  deleteDraftMock,
  fetchMessageMock,
  resetProviderMocks,
  seedAuthenticatedUser,
  seedEmailDraft,
  seedEmailThreadWithMessage,
  sendDraftMock,
  sendMock,
  truncateAllTables,
  updateDraftMock,
} from '@repo/testing';
import { getEmailDraftById, upsertEmailMessageByProviderMessageId } from '@repo/database';
import { VendorApiError } from '@repo/integrations/http';
import { beforeEach, describe, expect, test } from 'bun:test';
import { StatusCodes } from 'http-status-codes';
import * as z from 'zod';
import { app } from '../../src/app';
import { expectValidationProblem } from '../expect-validation-problem';
import { createAgentForWorkspace, seedConnectedGmailAccount } from './support/email-fixtures';
import { emailDraftAddMock, resetEmailQueueMock } from './support/email-queue.mock';
import {
  draftListResponseSchema,
  draftResponseSchema,
  threadListResponseSchema,
} from './email-schemas';

type FormValue = string | File | Array<string | File> | undefined;

function buildFormData(fields: Record<string, FormValue>): FormData {
  const formData = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined) continue;
    for (const entry of Array.isArray(value) ? value : [value]) {
      formData.append(key, entry);
    }
  }
  return formData;
}

// Draft lifecycle.
// `send` is covered separately
// in send.test.ts alongside POST /email/send, since both share the
// freshly-refactored multipart contract (validation/email.schema.ts).
// Trigger only enqueues (the worker owns writing the email_drafts row), so
// generating/ready rows for the edit/discard/pending tests are seeded
// directly (test/email/support/email-fixtures.ts's seedEmailDraft).

beforeEach(async () => {
  await truncateAllTables();
  resetProviderMocks();
  resetEmailQueueMock();
});

async function connectAccountWithAgent() {
  const { userId, workspaceId, personalWorkspaceId, cookieHeader } = await seedAuthenticatedUser();
  const { accountId, email } = await seedConnectedGmailAccount({ userId, cookieHeader });
  const agentId = await createAgentForWorkspace(cookieHeader, personalWorkspaceId);
  return {
    userId,
    workspaceId,
    personalWorkspaceId,
    cookieHeader,
    accountId,
    accountEmail: email,
    agentId,
  };
}

describe('POST /email/draft/trigger', () => {
  test('enqueues with the account default (no agentId override) and returns 202', async () => {
    const { cookieHeader, accountId } = await connectAccountWithAgent();
    const seeded = await seedEmailThreadWithMessage({ accountId });

    const response = await app.request('/email/draft/trigger', {
      method: 'POST',
      headers: { cookie: cookieHeader, 'content-type': 'application/json' },
      body: JSON.stringify({ threadId: seeded.thread.id, replyToMessageId: seeded.messageId }),
    });

    expect(response.status).toBe(StatusCodes.ACCEPTED);
    expect(emailDraftAddMock).toHaveBeenCalledTimes(1);
    const jobData = emailDraftAddMock.mock.calls[0]?.[1] as {
      accountId: string;
      threadId: string;
      replyToMessageId: string;
      agentId?: string;
    };
    expect(jobData).toMatchObject({
      accountId,
      threadId: seeded.thread.id,
      replyToMessageId: seeded.messageId,
    });
    expect(jobData.agentId).toBeUndefined();
  });

  test('enqueues with an explicit agentId override when the agent is owned by the caller', async () => {
    const { cookieHeader, accountId, agentId } = await connectAccountWithAgent();
    const seeded = await seedEmailThreadWithMessage({ accountId });

    const response = await app.request('/email/draft/trigger', {
      method: 'POST',
      headers: { cookie: cookieHeader, 'content-type': 'application/json' },
      body: JSON.stringify({
        threadId: seeded.thread.id,
        replyToMessageId: seeded.messageId,
        agentId,
      }),
    });

    expect(response.status).toBe(StatusCodes.ACCEPTED);
    const jobData = emailDraftAddMock.mock.calls[0]?.[1] as { agentId?: string };
    expect(jobData.agentId).toBe(agentId);
  });

  test('rejects an agentId of a shared workspace', async () => {
    const { cookieHeader, accountId, workspaceId } = await connectAccountWithAgent();
    const seeded = await seedEmailThreadWithMessage({ accountId });
    const sharedAgentId = await createAgentForWorkspace(cookieHeader, workspaceId);

    const response = await app.request('/email/draft/trigger', {
      method: 'POST',
      headers: { cookie: cookieHeader, 'content-type': 'application/json' },
      body: JSON.stringify({
        threadId: seeded.thread.id,
        replyToMessageId: seeded.messageId,
        agentId: sharedAgentId,
      }),
    });

    expect(response.status).toBe(StatusCodes.NOT_FOUND);
    expect(emailDraftAddMock).not.toHaveBeenCalled();
  });

  test('rejects an agentId owned by another user', async () => {
    const { cookieHeader, accountId } = await connectAccountWithAgent();
    const seeded = await seedEmailThreadWithMessage({ accountId });
    const other = await seedAuthenticatedUser();
    const otherAgentId = await createAgentForWorkspace(other.cookieHeader, other.workspaceId);

    const response = await app.request('/email/draft/trigger', {
      method: 'POST',
      headers: { cookie: cookieHeader, 'content-type': 'application/json' },
      body: JSON.stringify({
        threadId: seeded.thread.id,
        replyToMessageId: seeded.messageId,
        agentId: otherAgentId,
      }),
    });

    expect(response.status).toBe(StatusCodes.NOT_FOUND);
    expect(emailDraftAddMock).not.toHaveBeenCalled();
  });

  test('rejects a replyToMessageId that does not belong to threadId', async () => {
    const { cookieHeader, accountId } = await connectAccountWithAgent();
    const seededA = await seedEmailThreadWithMessage({ accountId });
    const seededB = await seedEmailThreadWithMessage({ accountId });

    const response = await app.request('/email/draft/trigger', {
      method: 'POST',
      headers: { cookie: cookieHeader, 'content-type': 'application/json' },
      body: JSON.stringify({ threadId: seededA.thread.id, replyToMessageId: seededB.messageId }),
    });

    expect(response.status).toBe(StatusCodes.BAD_REQUEST);
    expect(emailDraftAddMock).not.toHaveBeenCalled();
  });
});

describe('GET /email/draft/pending', () => {
  test('returns generating and ready drafts, not discarded/sent ones', async () => {
    const { cookieHeader, accountId, agentId } = await connectAccountWithAgent();
    const seeded = await seedEmailThreadWithMessage({ accountId });

    const generating = await seedEmailDraft({
      accountId,
      threadId: seeded.thread.id,
      agentId,
      status: 'generating',
    });
    const ready = await seedEmailDraft({
      accountId,
      threadId: seeded.thread.id,
      agentId,
      status: 'ready',
    });
    await seedEmailDraft({ accountId, threadId: seeded.thread.id, agentId, status: 'discarded' });
    await seedEmailDraft({ accountId, threadId: seeded.thread.id, agentId, status: 'sent' });

    const response = await app.request('/email/draft/pending', {
      headers: { cookie: cookieHeader },
    });

    expect(response.status).toBe(StatusCodes.OK);
    const body = draftListResponseSchema.parse(await response.json());
    expect(body.drafts.map((draft) => draft.id).sort()).toEqual([generating.id, ready.id].sort());
  });
});

describe('PATCH /email/draft/:draftId', () => {
  test('edits the draft content', async () => {
    const { cookieHeader, accountId, agentId } = await connectAccountWithAgent();
    const seeded = await seedEmailThreadWithMessage({ accountId });
    const draft = await seedEmailDraft({ accountId, threadId: seeded.thread.id, agentId });

    const response = await app.request(`/email/draft/${draft.id}`, {
      method: 'PATCH',
      headers: { cookie: cookieHeader, 'content-type': 'application/json' },
      body: JSON.stringify({ content: 'Edited reply body.' }),
    });

    expect(response.status).toBe(StatusCodes.OK);
    const body = draftResponseSchema.parse(await response.json());
    expect(body.draft.content).toBe('Edited reply body.');
  });

  test('404s for a draft on another account', async () => {
    const { cookieHeader } = await connectAccountWithAgent();
    const other = await connectAccountWithAgent();
    const seeded = await seedEmailThreadWithMessage({ accountId: other.accountId });
    const draft = await seedEmailDraft({
      accountId: other.accountId,
      threadId: seeded.thread.id,
      agentId: other.agentId,
    });

    const response = await app.request(`/email/draft/${draft.id}`, {
      method: 'PATCH',
      headers: { cookie: cookieHeader, 'content-type': 'application/json' },
      body: JSON.stringify({ content: 'Should not apply.' }),
    });

    expect(response.status).toBe(StatusCodes.NOT_FOUND);
  });
});

describe('POST /email/draft/:draftId/discard', () => {
  test('flips status to discarded', async () => {
    const { cookieHeader, accountId, agentId } = await connectAccountWithAgent();
    const seeded = await seedEmailThreadWithMessage({ accountId });
    const draft = await seedEmailDraft({
      accountId,
      threadId: seeded.thread.id,
      agentId,
      status: 'ready',
    });

    const response = await app.request(`/email/draft/${draft.id}/discard`, {
      method: 'POST',
      headers: { cookie: cookieHeader },
    });

    expect(response.status).toBe(StatusCodes.OK);
    const body = draftResponseSchema.parse(await response.json());
    expect(body.draft.status).toBe('discarded');
  });

  test('deletes the Gmail draft first when providerDraftId is set', async () => {
    const { cookieHeader, accountId, agentId } = await connectAccountWithAgent();
    const seeded = await seedEmailThreadWithMessage({ accountId });
    const draft = await seedEmailDraft({
      accountId,
      threadId: seeded.thread.id,
      agentId,
      status: 'ready',
      providerDraftId: 'gmail-draft-discard-1',
    });

    const response = await app.request(`/email/draft/${draft.id}/discard`, {
      method: 'POST',
      headers: { cookie: cookieHeader },
    });

    expect(response.status).toBe(StatusCodes.OK);
    expect(deleteDraftMock).toHaveBeenCalledTimes(1);
    expect(deleteDraftMock.mock.calls[0]?.[0]).toBe('gmail-draft-discard-1');
    const body = draftResponseSchema.parse(await response.json());
    expect(body.draft.status).toBe('discarded');
  });

  test('tolerates a 404 from Gmail (already gone) as success', async () => {
    const { cookieHeader, accountId, agentId } = await connectAccountWithAgent();
    const seeded = await seedEmailThreadWithMessage({ accountId });
    const draft = await seedEmailDraft({
      accountId,
      threadId: seeded.thread.id,
      agentId,
      status: 'ready',
      providerDraftId: 'gmail-draft-discard-2',
    });
    deleteDraftMock.mockImplementationOnce(() =>
      Promise.reject(new VendorApiError({ vendor: 'Gmail', status: 404 })),
    );

    const response = await app.request(`/email/draft/${draft.id}/discard`, {
      method: 'POST',
      headers: { cookie: cookieHeader },
    });

    expect(response.status).toBe(StatusCodes.OK);
    const body = draftResponseSchema.parse(await response.json());
    expect(body.draft.status).toBe('discarded');
  });

  test('surfaces a non-404 Gmail failure instead of silently discarding', async () => {
    const { cookieHeader, accountId, agentId } = await connectAccountWithAgent();
    const seeded = await seedEmailThreadWithMessage({ accountId });
    const draft = await seedEmailDraft({
      accountId,
      threadId: seeded.thread.id,
      agentId,
      status: 'ready',
      providerDraftId: 'gmail-draft-discard-3',
    });
    deleteDraftMock.mockImplementationOnce(() =>
      Promise.reject(new VendorApiError({ vendor: 'Gmail', status: 500 })),
    );

    const response = await app.request(`/email/draft/${draft.id}/discard`, {
      method: 'POST',
      headers: { cookie: cookieHeader },
    });

    expect(response.status).toBe(StatusCodes.INTERNAL_SERVER_ERROR);
  });
});

interface Participant {
  name: string | null;
  email: string;
}

const ADA = { name: 'Ada Lovelace', email: 'ada@example.test' };
const GRACE = { name: 'Grace Hopper', email: 'grace@example.test' };
const ALAN = { name: null, email: 'alan@example.test' };

async function seedMessage({
  accountId,
  from = ADA,
  to,
  cc,
}: {
  accountId: string;
  from?: Participant;
  to: Participant[];
  cc: Participant[];
}) {
  const seeded = await seedEmailThreadWithMessage({ accountId });
  await upsertEmailMessageByProviderMessageId({
    accountId,
    threadId: seeded.thread.id,
    providerMessageId: seeded.providerMessageId,
    from,
    to,
    cc,
    subject: 'Test subject',
    snippet: 'Test snippet',
    sentAt: new Date(),
    isUnread: true,
    isStarred: false,
    folder: 'inbox',
    labelIds: ['INBOX'],
    categoryId: null,
  });
  return seeded;
}

async function createReplyDraft({
  cookieHeader,
  seeded,
  replyAll,
}: {
  cookieHeader: string;
  seeded: Awaited<ReturnType<typeof seedMessage>>;
  replyAll?: boolean;
}) {
  const response = await app.request('/email/draft', {
    method: 'POST',
    headers: { cookie: cookieHeader, 'content-type': 'application/json' },
    body: JSON.stringify({
      kind: 'reply',
      threadId: seeded.thread.id,
      replyToMessageId: seeded.messageId,
      replyAll,
    }),
  });

  expect(response.status).toBe(StatusCodes.CREATED);
  const body = draftResponseSchema.parse(await response.json());
  return { to: body.draft.to, cc: body.draft.cc };
}

describe('POST /email/draft - creation per kind', () => {
  test('kind: new creates an empty, unthreaded, ready draft', async () => {
    const { cookieHeader } = await connectAccountWithAgent();

    const response = await app.request('/email/draft', {
      method: 'POST',
      headers: { cookie: cookieHeader, 'content-type': 'application/json' },
      body: JSON.stringify({ kind: 'new' }),
    });

    expect(response.status).toBe(StatusCodes.CREATED);
    const body = draftResponseSchema.parse(await response.json());
    expect(body.draft.origin).toBe('user');
    expect(body.draft.kind).toBe('new');
    expect(body.draft.threadId).toBeNull();
    expect(body.draft.replyToMessageId).toBeNull();
    expect(body.draft.to).toEqual([]);
    expect(body.draft.status).toBe('ready');
  });

  test('kind: new rejects a threadId', async () => {
    const { cookieHeader, accountId } = await connectAccountWithAgent();
    const seeded = await seedEmailThreadWithMessage({ accountId });

    const response = await app.request('/email/draft', {
      method: 'POST',
      headers: { cookie: cookieHeader, 'content-type': 'application/json' },
      body: JSON.stringify({ kind: 'new', threadId: seeded.thread.id }),
    });

    expect(response.status).toBe(StatusCodes.BAD_REQUEST);
  });

  test("kind: reply seeds `to` from the replied-to message's sender, and leaves `cc` empty", async () => {
    const { cookieHeader, accountId } = await connectAccountWithAgent();
    const seeded = await seedEmailThreadWithMessage({
      accountId,
      from: { name: 'Ada Lovelace', email: 'ada@example.test' },
    });

    const response = await app.request('/email/draft', {
      method: 'POST',
      headers: { cookie: cookieHeader, 'content-type': 'application/json' },
      body: JSON.stringify({
        kind: 'reply',
        threadId: seeded.thread.id,
        replyToMessageId: seeded.messageId,
      }),
    });

    expect(response.status).toBe(StatusCodes.CREATED);
    const body = draftResponseSchema.parse(await response.json());
    expect(body.draft.kind).toBe('reply');
    expect(body.draft.threadId).toBe(seeded.thread.id);
    expect(body.draft.replyToMessageId).toBe(seeded.messageId);
    expect(body.draft.to).toEqual([{ name: 'Ada Lovelace', email: 'ada@example.test' }]);
    expect(body.draft.cc).toEqual([]);
  });

  test('kind: reply with `replyAll` fills `cc` with the other `to` people, then `cc`, names included', async () => {
    const { cookieHeader, accountId, accountEmail } = await connectAccountWithAgent();
    const me = { name: 'Me', email: accountEmail };
    const seeded = await seedMessage({ accountId, to: [me, GRACE], cc: [ALAN] });

    const recipients = await createReplyDraft({ cookieHeader, seeded, replyAll: true });

    expect(recipients).toEqual({ to: [ADA], cc: [GRACE, ALAN] });
  });

  test("kind: reply with `replyAll` leaves out the user's own address, whatever its case", async () => {
    const { cookieHeader, accountId, accountEmail } = await connectAccountWithAgent();
    const me = { name: 'Me', email: accountEmail.toUpperCase() };
    const seeded = await seedMessage({ accountId, to: [me, GRACE], cc: [me, ALAN] });

    const recipients = await createReplyDraft({ cookieHeader, seeded, replyAll: true });

    expect(recipients).toEqual({ to: [ADA], cc: [GRACE, ALAN] });
  });

  test('kind: reply with `replyAll` names each address once and the sender only in `to`', async () => {
    const { cookieHeader, accountId } = await connectAccountWithAgent();
    const graceAgain = { name: null, email: 'Grace@Example.test' };
    const adaAgain = { name: null, email: 'ADA@example.test' };
    const seeded = await seedMessage({ accountId, to: [GRACE], cc: [graceAgain, adaAgain, ALAN] });

    const recipients = await createReplyDraft({ cookieHeader, seeded, replyAll: true });

    expect(recipients).toEqual({ to: [ADA], cc: [GRACE, ALAN] });
  });

  test("kind: reply with `replyAll` on the user's own message keeps its `to` and `cc`", async () => {
    const { cookieHeader, accountId, accountEmail } = await connectAccountWithAgent();
    const me = { name: 'Me', email: accountEmail };
    const seeded = await seedMessage({
      accountId,
      from: me,
      to: [GRACE, me],
      cc: [GRACE, ALAN, me],
    });

    const recipients = await createReplyDraft({ cookieHeader, seeded, replyAll: true });

    expect(recipients).toEqual({ to: [GRACE], cc: [ALAN] });
  });

  test("kind: reply with `replyAll` on the user's own message to nobody else keeps the plain reply's `to`", async () => {
    const { cookieHeader, accountId, accountEmail } = await connectAccountWithAgent();
    const me = { name: 'Me', email: accountEmail };
    const seeded = await seedMessage({ accountId, from: me, to: [me], cc: [ALAN] });

    const recipients = await createReplyDraft({ cookieHeader, seeded, replyAll: true });

    expect(recipients).toEqual({ to: [me], cc: [ALAN] });
  });

  test('kind: reply without `replyAll` addresses the sender only', async () => {
    const { cookieHeader, accountId } = await connectAccountWithAgent();
    const seeded = await seedMessage({ accountId, to: [GRACE], cc: [ALAN] });

    const recipients = await createReplyDraft({ cookieHeader, seeded });

    expect(recipients).toEqual({ to: [ADA], cc: [] });
  });

  test.each(['forward', 'new'] as const)('kind: %s rejects `replyAll`', async (kind) => {
    const { cookieHeader, accountId } = await connectAccountWithAgent();
    const seeded = await seedEmailThreadWithMessage({ accountId });
    const target =
      kind === 'new' ? {} : { threadId: seeded.thread.id, replyToMessageId: seeded.messageId };

    const response = await app.request('/email/draft', {
      method: 'POST',
      headers: { cookie: cookieHeader, 'content-type': 'application/json' },
      body: JSON.stringify({ kind, ...target, replyAll: true }),
    });

    expect(response.status).toBe(StatusCodes.BAD_REQUEST);
  });

  test('kind: reply starts `content`/`text` empty and seeds `quotedHtml`/`quotedText` with the quoted source message (buildReplyQuoteHtml)', async () => {
    const { cookieHeader, accountId } = await connectAccountWithAgent();
    const seeded = await seedEmailThreadWithMessage({
      accountId,
      from: { name: 'Ada Lovelace', email: 'ada@example.test' },
      htmlBody: '<p>Original message body.</p>',
    });

    const response = await app.request('/email/draft', {
      method: 'POST',
      headers: { cookie: cookieHeader, 'content-type': 'application/json' },
      body: JSON.stringify({
        kind: 'reply',
        threadId: seeded.thread.id,
        replyToMessageId: seeded.messageId,
      }),
    });

    expect(response.status).toBe(StatusCodes.CREATED);
    const body = draftResponseSchema.parse(await response.json());
    // `content`/`text` are the user's own reply text, which starts empty -
    // the quote no longer lives here.
    expect(body.draft.content).toBe('');
    expect(body.draft.text).toBe('');
    expect(body.draft.quotedHtml).toContain('Ada Lovelace &lt;ada@example.test&gt; wrote:');
    expect(body.draft.quotedHtml).toContain('<blockquote>');
    expect(body.draft.quotedHtml).toContain('<p>Original message body.</p>');
    expect(body.draft.quotedText).toContain('Ada Lovelace <ada@example.test> wrote:');
    expect(body.draft.quotedText).toContain('Original message body.');
  });

  test('kind: reply live-fetches the source body when it is not persisted yet (lazy-body gap), and falls back to a rendered HTML quote when the live message has no HTML part', async () => {
    const { cookieHeader, accountId } = await connectAccountWithAgent();
    const seeded = await seedEmailThreadWithMessage({
      accountId,
      from: { name: 'Ada Lovelace', email: 'ada@example.test' },
      withBody: false,
    });
    fetchMessageMock.mockImplementationOnce((messageId: string) =>
      Promise.resolve(
        buildFakeMailMessage({
          id: messageId,
          body: { text: 'Live-fetched body.', html: null, attachments: [] },
        }),
      ),
    );

    const response = await app.request('/email/draft', {
      method: 'POST',
      headers: { cookie: cookieHeader, 'content-type': 'application/json' },
      body: JSON.stringify({
        kind: 'reply',
        threadId: seeded.thread.id,
        replyToMessageId: seeded.messageId,
      }),
    });

    expect(response.status).toBe(StatusCodes.CREATED);
    expect(fetchMessageMock).toHaveBeenCalledTimes(1);
    const body = draftResponseSchema.parse(await response.json());
    expect(body.draft.quotedHtml).toContain('<blockquote>');
    expect(body.draft.quotedHtml).toContain('Live-fetched body.');
    expect(body.draft.quotedText).toContain('Live-fetched body.');
  });

  test('kind: reply 400s without a threadId', async () => {
    const { cookieHeader } = await connectAccountWithAgent();

    const response = await app.request('/email/draft', {
      method: 'POST',
      headers: { cookie: cookieHeader, 'content-type': 'application/json' },
      body: JSON.stringify({ kind: 'reply' }),
    });

    expect(response.status).toBe(StatusCodes.BAD_REQUEST);
  });

  test("kind: forward seeds empty recipients plus the forwarded message's attachments", async () => {
    const { cookieHeader, accountId } = await connectAccountWithAgent();
    const seeded = await seedEmailThreadWithMessage({ accountId });

    fetchMessageMock.mockImplementationOnce((messageId: string) =>
      Promise.resolve(
        buildFakeMailMessage({
          id: messageId,
          body: {
            text: 'Body',
            html: null,
            attachments: [
              {
                partId: '1',
                attachmentId: 'att-1',
                filename: 'invoice.pdf',
                mimeType: 'application/pdf',
                size: 1234,
                inline: false,
              },
            ],
          },
        }),
      ),
    );

    const response = await app.request('/email/draft', {
      method: 'POST',
      headers: { cookie: cookieHeader, 'content-type': 'application/json' },
      body: JSON.stringify({
        kind: 'forward',
        threadId: seeded.thread.id,
        replyToMessageId: seeded.messageId,
      }),
    });

    expect(response.status).toBe(StatusCodes.CREATED);
    const body = draftResponseSchema.parse(await response.json());
    expect(body.draft.kind).toBe('forward');
    expect(body.draft.to).toEqual([]);
    // `content` is the user's own text, empty until they type; the
    // quoted-source seed (same helper as reply) lives in `quotedHtml`.
    expect(body.draft.content).toBe('');
    expect(body.draft.quotedHtml).toContain('wrote:');
    expect(body.draft.quotedHtml).toContain('<blockquote>');
    expect(body.draft.quotedHtml).toContain('<p>Hello, this is a seeded message body.</p>');
    expect(body.draft.attachments).toHaveLength(1);
    expect(body.draft.attachments[0]).toMatchObject({
      filename: 'invoice.pdf',
      mimeType: 'application/pdf',
      size: 1234,
    });
    // A forward's carried-over attachment is tied to the forwarded message until it is written.
    const stored = await getEmailDraftById({ id: body.draft.id, accountId });
    expect(stored?.attachments[0]).toMatchObject({
      providerMessageId: seeded.providerMessageId,
      providerAttachmentId: 'att-1',
      partId: '1',
    });
  });

  test('409s with the existing draft (same envelope a create returns) when the thread already has a non-terminal draft', async () => {
    const { cookieHeader, accountId } = await connectAccountWithAgent();
    const seeded = await seedEmailThreadWithMessage({ accountId });

    const first = await app.request('/email/draft', {
      method: 'POST',
      headers: { cookie: cookieHeader, 'content-type': 'application/json' },
      body: JSON.stringify({
        kind: 'reply',
        threadId: seeded.thread.id,
        replyToMessageId: seeded.messageId,
      }),
    });
    expect(first.status).toBe(StatusCodes.CREATED);
    const firstBody = draftResponseSchema.parse(await first.json());

    const second = await app.request('/email/draft', {
      method: 'POST',
      headers: { cookie: cookieHeader, 'content-type': 'application/json' },
      body: JSON.stringify({
        kind: 'reply',
        threadId: seeded.thread.id,
        replyToMessageId: seeded.messageId,
      }),
    });

    expect(second.status).toBe(StatusCodes.CONFLICT);
    const secondBody = z
      .object({ draft: z.object({ id: z.string(), kind: z.string() }) })
      .parse(await second.json());
    expect(secondBody.draft.id).toBe(firstBody.draft.id);
    expect(secondBody.draft.kind).toBe('reply');
  });
});

describe('GET /email/draft/:draftId', () => {
  test('returns the draft by id', async () => {
    const { cookieHeader, accountId, agentId } = await connectAccountWithAgent();
    const seeded = await seedEmailThreadWithMessage({ accountId });
    const draft = await seedEmailDraft({ accountId, threadId: seeded.thread.id, agentId });

    const response = await app.request(`/email/draft/${draft.id}`, {
      headers: { cookie: cookieHeader },
    });

    expect(response.status).toBe(StatusCodes.OK);
    const body = draftResponseSchema.parse(await response.json());
    expect(body.draft.id).toBe(draft.id);
  });

  test('404s for a draft on another account', async () => {
    const { cookieHeader } = await connectAccountWithAgent();
    const other = await connectAccountWithAgent();
    const seeded = await seedEmailThreadWithMessage({ accountId: other.accountId });
    const draft = await seedEmailDraft({
      accountId: other.accountId,
      threadId: seeded.thread.id,
      agentId: other.agentId,
    });

    const response = await app.request(`/email/draft/${draft.id}`, {
      headers: { cookie: cookieHeader },
    });

    expect(response.status).toBe(StatusCodes.NOT_FOUND);
  });
});

describe('PATCH /email/draft/:draftId - widened editable set', () => {
  test('accepts to, cc, bcc, subject together with content', async () => {
    const { cookieHeader, accountId, agentId } = await connectAccountWithAgent();
    const seeded = await seedEmailThreadWithMessage({ accountId });
    const draft = await seedEmailDraft({ accountId, threadId: seeded.thread.id, agentId });

    const response = await app.request(`/email/draft/${draft.id}`, {
      method: 'PATCH',
      headers: { cookie: cookieHeader, 'content-type': 'application/json' },
      body: JSON.stringify({
        to: [{ name: 'A', email: 'a@example.test' }],
        cc: [{ name: null, email: 'b@example.test' }],
        subject: 'New subject',
      }),
    });

    expect(response.status).toBe(StatusCodes.OK);
    const body = draftResponseSchema.parse(await response.json());
    expect(body.draft.to).toEqual([{ name: 'A', email: 'a@example.test' }]);
    expect(body.draft.cc).toEqual([{ name: null, email: 'b@example.test' }]);
    expect(body.draft.subject).toBe('New subject');
  });

  test('accepts and persists `text` alongside `content`', async () => {
    const { cookieHeader, accountId, agentId } = await connectAccountWithAgent();
    const seeded = await seedEmailThreadWithMessage({ accountId });
    const draft = await seedEmailDraft({ accountId, threadId: seeded.thread.id, agentId });

    const response = await app.request(`/email/draft/${draft.id}`, {
      method: 'PATCH',
      headers: { cookie: cookieHeader, 'content-type': 'application/json' },
      body: JSON.stringify({ content: '<p>Edited reply body.</p>', text: 'Edited reply body.' }),
    });

    expect(response.status).toBe(StatusCodes.OK);
    const body = draftResponseSchema.parse(await response.json());
    expect(body.draft.content).toBe('<p>Edited reply body.</p>');
    expect(body.draft.text).toBe('Edited reply body.');
  });

  test('422s when the body includes a creation-only field (origin)', async () => {
    const { cookieHeader, accountId, agentId } = await connectAccountWithAgent();
    const seeded = await seedEmailThreadWithMessage({ accountId });
    const draft = await seedEmailDraft({ accountId, threadId: seeded.thread.id, agentId });

    const response = await app.request(`/email/draft/${draft.id}`, {
      method: 'PATCH',
      headers: { cookie: cookieHeader, 'content-type': 'application/json' },
      body: JSON.stringify({ content: 'Edited', origin: 'ai' }),
    });

    expect(response.status).toBe(StatusCodes.UNPROCESSABLE_ENTITY);
  });

  test('422s when the body includes a creation-only field (threadId)', async () => {
    const { cookieHeader, accountId, agentId } = await connectAccountWithAgent();
    const seeded = await seedEmailThreadWithMessage({ accountId });
    const draft = await seedEmailDraft({ accountId, threadId: seeded.thread.id, agentId });

    const response = await app.request(`/email/draft/${draft.id}`, {
      method: 'PATCH',
      headers: { cookie: cookieHeader, 'content-type': 'application/json' },
      body: JSON.stringify({ content: 'Edited', threadId: seeded.thread.id }),
    });

    expect(response.status).toBe(StatusCodes.UNPROCESSABLE_ENTITY);
  });
});

describe('PATCH /email/draft/:draftId - draft-only attachment write-back', () => {
  test('a draft with attachments does NOT write back on a body-only save without `flush`', async () => {
    const { cookieHeader, accountId, agentId } = await connectAccountWithAgent();
    const seeded = await seedEmailThreadWithMessage({ accountId });
    const draft = await seedEmailDraft({
      accountId,
      threadId: seeded.thread.id,
      agentId,
      to: [{ name: null, email: 'someone@example.test' }],
      providerDraftId: 'gmail-draft-attach-2',
      attachments: [
        {
          id: 'own-attachment',
          providerMessageId: null,
          partId: '1',
          providerAttachmentId: 'gmail-att-2',
          filename: 'inline.png',
          mimeType: 'image/png',
          size: 10,
          contentId: null,
          inline: false,
        },
      ],
    });

    const response = await app.request(`/email/draft/${draft.id}`, {
      method: 'PATCH',
      headers: { cookie: cookieHeader, 'content-type': 'application/json' },
      body: JSON.stringify({ content: 'Just typing, no flush.' }),
    });

    expect(response.status).toBe(StatusCodes.OK);
    expect(updateDraftMock).not.toHaveBeenCalled();
  });

  test('`flush: true` forces the write-back even on a body-only save', async () => {
    const { cookieHeader, accountId, agentId } = await connectAccountWithAgent();
    const seeded = await seedEmailThreadWithMessage({ accountId });
    const draft = await seedEmailDraft({
      accountId,
      threadId: seeded.thread.id,
      agentId,
      to: [{ name: null, email: 'someone@example.test' }],
      providerDraftId: 'gmail-draft-attach-3',
      attachments: [
        {
          id: 'own-attachment',
          providerMessageId: null,
          partId: '1',
          providerAttachmentId: 'gmail-att-3',
          filename: 'inline.png',
          mimeType: 'image/png',
          size: 10,
          contentId: null,
          inline: false,
        },
      ],
    });

    const response = await app.request(`/email/draft/${draft.id}`, {
      method: 'PATCH',
      headers: { cookie: cookieHeader, 'content-type': 'application/json' },
      body: JSON.stringify({ content: 'Panel is closing.', flush: true }),
    });

    expect(response.status).toBe(StatusCodes.OK);
    expect(updateDraftMock).toHaveBeenCalledTimes(1);
    expect(updateDraftMock.mock.calls[0]?.[0]).toBe('gmail-draft-attach-3');
  });
});

describe('POST /email/draft/:draftId/send - providerDraftId set', () => {
  test('flushes the final content with updateDraft, then sendDraft (never plain send)', async () => {
    const { cookieHeader, accountId, agentId } = await connectAccountWithAgent();
    const seeded = await seedEmailThreadWithMessage({ accountId });
    const draft = await seedEmailDraft({
      accountId,
      threadId: seeded.thread.id,
      agentId,
      replyToMessageId: seeded.messageId,
      status: 'ready',
      providerDraftId: 'gmail-draft-send-1',
    });

    const formData = buildFormData({
      to: 'recipient@example.test',
      subject: 'Re: Hello',
      text: 'Final content before sending.',
    });

    const response = await app.request(`/email/draft/${draft.id}/send`, {
      method: 'POST',
      headers: { cookie: cookieHeader },
      body: formData,
    });

    expect(response.status).toBe(StatusCodes.CREATED);
    expect(updateDraftMock).toHaveBeenCalledTimes(1);
    expect(updateDraftMock.mock.calls[0]?.[0]).toBe('gmail-draft-send-1');
    expect(sendDraftMock).toHaveBeenCalledTimes(1);
    expect(sendDraftMock.mock.calls[0]?.[0]).toBe('gmail-draft-send-1');
    expect(sendMock).not.toHaveBeenCalled();

    const draftsResponse = await app.request(`/email/draft?threadId=${seeded.thread.id}`, {
      headers: { cookie: cookieHeader },
    });
    const draftsBody = draftListResponseSchema.parse(await draftsResponse.json());
    const updated = draftsBody.drafts.find((d) => d.id === draft.id);
    expect(updated?.status).toBe('sent');
    expect(updated?.providerDraftId).toBeNull();
  });

  test('uses the regular send path (no updateDraft/sendDraft) when providerDraftId is null', async () => {
    const { cookieHeader, accountId, agentId } = await connectAccountWithAgent();
    const seeded = await seedEmailThreadWithMessage({ accountId });
    const draft = await seedEmailDraft({
      accountId,
      threadId: seeded.thread.id,
      agentId,
      replyToMessageId: seeded.messageId,
      status: 'ready',
    });

    const formData = buildFormData({
      to: 'recipient@example.test',
      subject: 'Re: Hello',
      text: 'Body',
    });

    const response = await app.request(`/email/draft/${draft.id}/send`, {
      method: 'POST',
      headers: { cookie: cookieHeader },
      body: formData,
    });

    expect(response.status).toBe(StatusCodes.CREATED);
    expect(sendMock).toHaveBeenCalledTimes(1);
    expect(updateDraftMock).not.toHaveBeenCalled();
    expect(sendDraftMock).not.toHaveBeenCalled();
  });
});

describe('POST /email/draft/:draftId/send - the original message', () => {
  const QUOTED_HTML = '<blockquote><p>Quoted body.</p></blockquote>';
  const QUOTED_TEXT = 'Quoted body.';
  const USER_PARTS = { html: '<p>My new reply.</p>', text: 'My new reply.' };
  const WITH_ORIGINAL = {
    html: `${USER_PARTS.html}${QUOTED_HTML}`,
    text: `${USER_PARTS.text}\n\n${QUOTED_TEXT}`,
  };

  interface OutgoingParts {
    html?: string;
    text?: string;
  }

  async function seedQuotingDraft(overrides: {
    kind?: 'reply' | 'forward';
    providerDraftId?: string;
    quotedHtml?: string | null;
    quotedText?: string | null;
  }) {
    const { cookieHeader, accountId } = await connectAccountWithAgent();
    const draft = await seedEmailDraft({
      accountId,
      origin: 'user',
      quotedHtml: QUOTED_HTML,
      quotedText: QUOTED_TEXT,
      ...overrides,
    });
    return { cookieHeader, draftId: draft.id };
  }

  async function sendDraft(
    { cookieHeader, draftId }: { cookieHeader: string; draftId: string },
    fields: Record<string, FormValue>,
  ) {
    const response = await app.request(`/email/draft/${draftId}/send`, {
      method: 'POST',
      headers: { cookie: cookieHeader },
      body: buildFormData({ to: 'recipient@example.test', subject: 'Re: Hello', ...fields }),
    });
    expect(response.status).toBe(StatusCodes.CREATED);
  }

  test.each(['reply', 'forward'] as const)(
    'a %s already in the mailbox is sent with the original below the text, once',
    async (kind) => {
      const seeded = await seedQuotingDraft({ kind, providerDraftId: 'gmail-draft-quote-1' });

      await sendDraft(seeded, USER_PARTS);

      expect(updateDraftMock).toHaveBeenCalledTimes(1);
      const written = updateDraftMock.mock.calls[0]?.[1] as OutgoingParts;
      expect({ html: written.html, text: written.text }).toEqual(WITH_ORIGINAL);
      expect(sendDraftMock).toHaveBeenCalledTimes(1);
    },
  );

  test.each(['reply', 'forward'] as const)(
    'a %s never written to the mailbox is sent with the original below the text, once',
    async (kind) => {
      const seeded = await seedQuotingDraft({ kind });

      await sendDraft(seeded, USER_PARTS);

      expect(sendMock).toHaveBeenCalledTimes(1);
      const sent = sendMock.mock.calls[0]?.[0] as OutgoingParts;
      expect({ html: sent.html, text: sent.text }).toEqual(WITH_ORIGINAL);
    },
  );

  test("a draft without a quote is sent with only the user's text", async () => {
    const seeded = await seedQuotingDraft({ quotedHtml: null, quotedText: null });

    await sendDraft(seeded, USER_PARTS);

    const sent = sendMock.mock.calls[0]?.[0] as OutgoingParts;
    expect({ html: sent.html, text: sent.text }).toEqual(USER_PARTS);
  });

  test('a request with only `text` gets no HTML part', async () => {
    const seeded = await seedQuotingDraft({});

    await sendDraft(seeded, { text: USER_PARTS.text });

    const sent = sendMock.mock.calls[0]?.[0] as OutgoingParts;
    expect(sent.html).toBeUndefined();
    expect(sent.text).toBe(WITH_ORIGINAL.text);
  });

  test('the stored draft keeps the text without the quote after a send', async () => {
    const seeded = await seedQuotingDraft({});

    await sendDraft(seeded, { ...USER_PARTS, content: USER_PARTS.html });

    const response = await app.request(`/email/draft/${seeded.draftId}`, {
      headers: { cookie: seeded.cookieHeader },
    });
    const { draft } = draftResponseSchema.parse(await response.json());
    expect({ content: draft.content, text: draft.text }).toEqual({
      content: USER_PARTS.html,
      text: USER_PARTS.text,
    });
  });
});

describe('GET /email/thread - draft folder exclusion', () => {
  test('a message with folder draft is excluded from inbox and the default (no-folder) view', async () => {
    const { cookieHeader, accountId } = await connectAccountWithAgent();
    const ordinary = await seedEmailThreadWithMessage({ accountId, folder: 'inbox' });
    await seedEmailThreadWithMessage({ accountId, folder: 'draft' });

    const inboxResponse = await app.request('/email/thread?folder=inbox', {
      headers: { cookie: cookieHeader },
    });
    const inboxBody = threadListResponseSchema.parse(await inboxResponse.json());
    expect(inboxBody.threads.map((t) => t.id)).toEqual([ordinary.thread.id]);

    const defaultResponse = await app.request('/email/thread', {
      headers: { cookie: cookieHeader },
    });
    const defaultBody = threadListResponseSchema.parse(await defaultResponse.json());
    expect(defaultBody.threads.map((t) => t.id)).toEqual([ordinary.thread.id]);
  });
});

describe('PATCH /email/draft/:draftId - Gmail write-back reads html/text straight off the row', () => {
  test('a push to Gmail carries `content` as the html part and `text` as the text part, unconverted', async () => {
    const { cookieHeader, accountId, agentId } = await connectAccountWithAgent();
    const seeded = await seedEmailThreadWithMessage({ accountId });
    const draft = await seedEmailDraft({
      accountId,
      threadId: seeded.thread.id,
      agentId,
      content: '',
      text: '',
    });

    const response = await app.request(`/email/draft/${draft.id}`, {
      method: 'PATCH',
      headers: { cookie: cookieHeader, 'content-type': 'application/json' },
      body: JSON.stringify({
        content: '<p><strong>Bold</strong> reply text.</p>',
        text: 'Bold reply text.',
      }),
    });

    expect(response.status).toBe(StatusCodes.OK);
    // No providerDraftId yet on this draft, so the write-back creates one.
    expect(createDraftMock).toHaveBeenCalledTimes(1);
    const input = createDraftMock.mock.calls[0]?.[0] as { html?: string; text?: string };
    // No markdownToHtml conversion at write-back time: `content` is already
    // HTML and is passed straight through as the `html` MIME part.
    expect(input.html).toBe('<p><strong>Bold</strong> reply text.</p>');
    expect(input.text).toBe('Bold reply text.');
  });

  test('a push to Gmail joins `content` with `quotedHtml` (and `text` with `quotedText`) via joinDraftContentWithQuote', async () => {
    const { cookieHeader, accountId, agentId } = await connectAccountWithAgent();
    const seeded = await seedEmailThreadWithMessage({ accountId });
    const draft = await seedEmailDraft({
      accountId,
      threadId: seeded.thread.id,
      agentId,
      content: '',
      text: '',
      quotedHtml: '<blockquote><p>Quoted body.</p></blockquote>',
      quotedText: 'Quoted body.',
    });

    const response = await app.request(`/email/draft/${draft.id}`, {
      method: 'PATCH',
      headers: { cookie: cookieHeader, 'content-type': 'application/json' },
      body: JSON.stringify({
        content: '<p>My new reply.</p>',
        text: 'My new reply.',
      }),
    });

    expect(response.status).toBe(StatusCodes.OK);
    expect(createDraftMock).toHaveBeenCalledTimes(1);
    const input = createDraftMock.mock.calls[0]?.[0] as { html?: string; text?: string };
    expect(input.html).toBe('<p>My new reply.</p><blockquote><p>Quoted body.</p></blockquote>');
    expect(input.text).toBe('My new reply.\n\nQuoted body.');
  });

  test('a push of a quote with no user text yet has no leading blank line', async () => {
    const { cookieHeader, accountId } = await connectAccountWithAgent();
    const draft = await seedEmailDraft({
      accountId,
      to: [{ email: 'recipient@example.test', name: null }],
      content: '',
      text: '',
      quotedHtml: '<blockquote><p>Quoted body.</p></blockquote>',
      quotedText: 'Quoted body.',
    });

    const response = await app.request(`/email/draft/${draft.id}`, {
      method: 'PATCH',
      headers: { cookie: cookieHeader, 'content-type': 'application/json' },
      body: JSON.stringify({ subject: 'Re: Hello' }),
    });

    expect(response.status).toBe(StatusCodes.OK);
    const input = createDraftMock.mock.calls[0]?.[0] as { text?: string };
    expect(input.text).toBe('Quoted body.');
  });
});

describe('PATCH /email/draft/:draftId length limits', () => {
  async function patchDraftWith(field: string, length: number) {
    const { cookieHeader, accountId, agentId } = await connectAccountWithAgent();
    const seeded = await seedEmailThreadWithMessage({ accountId });
    const draft = await seedEmailDraft({ accountId, threadId: seeded.thread.id, agentId });
    return app.request(`/email/draft/${draft.id}`, {
      method: 'PATCH',
      headers: { cookie: cookieHeader, 'content-type': 'application/json' },
      body: JSON.stringify({ [field]: 'a'.repeat(length) }),
    });
  }

  test.each([
    ['subject', 1_000],
    ['content', 1_000_000],
    ['text', 1_000_000],
  ])('accepts a %s of %i characters', async (field, length) => {
    const response = await patchDraftWith(field, length);

    expect(response.status).toBe(StatusCodes.OK);
  });

  test.each([
    ['subject', 1_001],
    ['content', 1_000_001],
    ['text', 1_000_001],
  ])('rejects a %s of %i characters', async (field, length) => {
    const response = await patchDraftWith(field, length);

    await expectValidationProblem(response, { pointer: `#/${field}`, rule: 'too_big' });
  });
});
