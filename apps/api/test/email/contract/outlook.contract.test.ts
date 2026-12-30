import {
  GRAPH_ENDPOINTS,
  GRAPH_MAILBOX,
  GRAPH_NOT_FOUND_BODY,
  failVendorEndpoint,
  graphDrafts,
  MAILBOX_ALICE,
  resetProviderMocks,
  seedAuthenticatedUser,
  truncateAllTables,
  useRealMailProviders,
  vendorRequestsTo,
} from '@repo/testing';
import type { VendorRequest } from '@repo/testing';
import { beforeEach, describe, expect, test } from 'bun:test';
import { StatusCodes } from 'http-status-codes';
import * as z from 'zod';
import { app } from '../../../src/app';
import { resetEmailQueueMock } from '../support/email-queue.mock';
import { seedConnectedMicrosoftAccount } from '../support/email-fixtures';
import {
  createRealMailProvider,
  DRAFT_TEXT,
  expected,
  listedNames,
  namesAndContents,
  NOTE,
  PHOTO,
  REPORT,
  runDraftAttachmentContract,
} from './draft-attachment.scenarios';
import {
  createDraftRouteClient,
  FORWARDED,
  listedFiles,
  resetDraftRouteState,
  runDraftAttachmentRouteContract,
} from '../support/draft-attachment-route-contract';
import type { DraftRouteVendor } from '../support/draft-attachment-route-contract';
import { runMailContract } from '../support/mail-contract';
import type { SentMessageSummary } from '../support/mail-contract';

const recipientsSchema = z.array(z.object({ emailAddress: z.object({ address: z.string() }) }));

const messagePatchSchema = z.object({
  subject: z.string().optional(),
  toRecipients: recipientsSchema.optional(),
  bccRecipients: recipientsSchema.optional(),
});

function readSentMessage(): SentMessageSummary {
  const [sendRequest] = vendorRequestsTo(GRAPH_ENDPOINTS.send);
  const draftId = sendRequest?.url.pathname.split('/').at(-2);
  const patch = vendorRequestsTo(GRAPH_ENDPOINTS.patchMessage)
    .filter((request) => request.url.pathname.endsWith(`/messages/${draftId}`))
    .map((request) => messagePatchSchema.parse(JSON.parse(request.body ?? '{}')))
    .at(-1);

  return {
    subject: patch?.subject ?? null,
    recipients: (patch?.toRecipients ?? []).map((recipient) => recipient.emailAddress.address),
    bcc: (patch?.bccRecipients ?? []).map((recipient) => recipient.emailAddress.address),
  };
}

function readSearchQuery(request: VendorRequest): string | null {
  const search = request.url.searchParams.get('$search');
  return search?.replace(/^"(.*)"$/, '$1') ?? null;
}

runMailContract({
  name: 'Outlook (Microsoft Graph)',
  seedMailbox: seedConnectedMicrosoftAccount,
  mailbox: {
    emailAddress: GRAPH_MAILBOX.emailAddress,
    threadId: GRAPH_MAILBOX.conversationId,
    firstMessageId: GRAPH_MAILBOX.firstMessageId,
    attachmentPartId: GRAPH_MAILBOX.attachmentId,
    draftId: GRAPH_MAILBOX.draftId,
  },
  endpoints: {
    thread: GRAPH_ENDPOINTS.messages,
    search: GRAPH_ENDPOINTS.messages,
    star: GRAPH_ENDPOINTS.patchMessage,
    send: GRAPH_ENDPOINTS.send,
    deleteDraft: GRAPH_ENDPOINTS.deleteMessage,
  },
  notFoundBody: GRAPH_NOT_FOUND_BODY,
  readSearchQuery,
  readSentMessage,
});

const UPLOAD_CHUNK_BYTES = 4 * 1024 * 1024;

describe('Outlook (Microsoft Graph) only', () => {
  beforeEach(async () => {
    await truncateAllTables();
    resetProviderMocks();
    resetEmailQueueMock();
    useRealMailProviders();
  });

  test('uploads a large attachment in chunks without the bearer token', async () => {
    const { userId, cookieHeader } = await seedAuthenticatedUser();
    await seedConnectedMicrosoftAccount({ userId, cookieHeader });
    const largeFile = new File([new Uint8Array(UPLOAD_CHUNK_BYTES + 1024)], 'scan.pdf', {
      type: 'application/pdf',
    });
    const form = new FormData();
    form.append('to', MAILBOX_ALICE.address);
    form.append('subject', 'Large attachment');
    form.append('html', '<p>See the scan.</p>');
    form.append('files', largeFile);

    const response = await app.request('/email/send', {
      method: 'POST',
      headers: { cookie: cookieHeader },
      body: form,
    });

    expect(response.status).toBe(StatusCodes.CREATED);
    const chunks = vendorRequestsTo(GRAPH_ENDPOINTS.uploadChunk);
    expect(chunks.map((chunk) => chunk.headers.get('Content-Range'))).toEqual([
      `bytes 0-${UPLOAD_CHUNK_BYTES - 1}/${largeFile.size}`,
      `bytes ${UPLOAD_CHUNK_BYTES}-${largeFile.size - 1}/${largeFile.size}`,
    ]);
    expect(chunks.every((chunk) => !chunk.headers.has('Authorization'))).toBe(true);
    expect(vendorRequestsTo(GRAPH_ENDPOINTS.send)).toHaveLength(1);
  });
});

runDraftAttachmentContract({
  name: 'Outlook',
  integrationId: 'outlook-mail',
  draftId: GRAPH_MAILBOX.draftId,
  drafts: graphDrafts,
  breakWrite: () => failVendorEndpoint(GRAPH_ENDPOINTS.addAttachment, { status: 500 }),
});

const LARGE_FILE = {
  filename: 'scan.pdf',
  mimeType: 'application/pdf',
  content: Buffer.alloc(UPLOAD_CHUNK_BYTES + 1024, 7),
};

describe('Outlook draft attachments only', () => {
  const draftId = GRAPH_MAILBOX.draftId;

  beforeEach(() => resetProviderMocks());

  test('sends no attachment request for a kept file', async () => {
    graphDrafts.seed(draftId, { attachments: [REPORT, PHOTO] });

    await createRealMailProvider('outlook-mail').updateDraft(draftId, DRAFT_TEXT);

    expect(vendorRequestsTo(GRAPH_ENDPOINTS.addAttachment)).toHaveLength(0);
    expect(vendorRequestsTo(GRAPH_ENDPOINTS.deleteAttachment)).toHaveLength(0);
    expect(vendorRequestsTo(GRAPH_ENDPOINTS.attachment)).toHaveLength(0);
  });

  test('keeps an attached email and a cloud file link', async () => {
    graphDrafts.seed(draftId, {
      attachments: [
        { ...NOTE, filename: 'Attached email', kind: 'item' },
        { ...NOTE, filename: 'Cloud file', kind: 'reference' },
      ],
    });
    const provider = createRealMailProvider('outlook-mail');

    const updated = await provider.updateDraft(draftId, DRAFT_TEXT);

    expect(listedNames(updated)).toEqual(['Attached email', 'Cloud file']);
    expect(graphDrafts.find(draftId)?.attachments.map((entry) => entry.kind)).toEqual([
      'item',
      'reference',
    ]);
    expect(vendorRequestsTo(GRAPH_ENDPOINTS.attachment)).toHaveLength(0);
  });

  test('lists an inline image although Graph does not count it as an attachment', async () => {
    graphDrafts.seed(draftId, {
      attachments: [{ ...PHOTO, contentId: 'logo@example.test', inline: true }],
    });

    const draft = await createRealMailProvider('outlook-mail').getDraft(draftId);

    expect(listedNames(draft)).toEqual(['photo.png']);
  });

  test('deletes what it added when a later upload fails', async () => {
    graphDrafts.seed(draftId, { attachments: [REPORT] });
    failVendorEndpoint(GRAPH_ENDPOINTS.uploadChunk, { status: 400 });

    const update = createRealMailProvider('outlook-mail').updateDraft(draftId, {
      ...DRAFT_TEXT,
      attachments: [NOTE, LARGE_FILE],
    });

    await expect(update).rejects.toThrow();
    expect(namesAndContents(graphDrafts.find(draftId))).toEqual(expected(REPORT));
  });

  test('keeps the upload error when the cleanup fails too', async () => {
    graphDrafts.seed(draftId, { attachments: [REPORT] });
    failVendorEndpoint(GRAPH_ENDPOINTS.uploadChunk, { status: 400 });
    failVendorEndpoint(GRAPH_ENDPOINTS.deleteAttachment, { status: 403 });

    const update = createRealMailProvider('outlook-mail').updateDraft(draftId, {
      ...DRAFT_TEXT,
      attachments: [NOTE, LARGE_FILE],
    });

    await expect(update).rejects.toMatchObject({ status: 400 });
  });

  test('deletes what it added when a removal fails', async () => {
    graphDrafts.seed(draftId, { attachments: [REPORT] });
    const provider = createRealMailProvider('outlook-mail');
    const { body } = await provider.getDraft(draftId);
    failVendorEndpoint(GRAPH_ENDPOINTS.deleteAttachment, { status: 403, times: 1 });

    const update = provider.updateDraft(draftId, {
      ...DRAFT_TEXT,
      attachments: [NOTE],
      removeAttachments: body.attachments,
    });

    await expect(update).rejects.toThrow();
    expect(namesAndContents(graphDrafts.find(draftId))).toEqual(expected(REPORT));
  });

  test('does not repeat adding a file after a server error', async () => {
    graphDrafts.seed(draftId);
    failVendorEndpoint(GRAPH_ENDPOINTS.addAttachment, { status: 503, times: 1 });

    const update = createRealMailProvider('outlook-mail').updateDraft(draftId, {
      ...DRAFT_TEXT,
      attachments: [NOTE],
    });

    await expect(update).rejects.toThrow();
    expect(vendorRequestsTo(GRAPH_ENDPOINTS.addAttachment)).toHaveLength(1);
  });

  test('does not repeat opening an upload session after a server error', async () => {
    graphDrafts.seed(draftId);
    failVendorEndpoint(GRAPH_ENDPOINTS.createUploadSession, { status: 503, times: 1 });

    const update = createRealMailProvider('outlook-mail').updateDraft(draftId, {
      ...DRAFT_TEXT,
      attachments: [LARGE_FILE],
    });

    await expect(update).rejects.toThrow();
    expect(vendorRequestsTo(GRAPH_ENDPOINTS.createUploadSession)).toHaveLength(1);
  });

  test('uploads a large file whole', async () => {
    graphDrafts.seed(draftId);

    await createRealMailProvider('outlook-mail').updateDraft(draftId, {
      ...DRAFT_TEXT,
      attachments: [LARGE_FILE],
    });

    const [uploaded] = graphDrafts.find(draftId)?.attachments ?? [];
    expect(uploaded?.content.equals(LARGE_FILE.content)).toBe(true);
  });
});

const OUTLOOK_ROUTE_VENDOR: DraftRouteVendor = {
  name: 'Outlook',
  seedMailbox: seedConnectedMicrosoftAccount,
  drafts: graphDrafts,
  draftId: GRAPH_MAILBOX.draftId,
  threadId: GRAPH_MAILBOX.conversationId,
  sourceMessageId: GRAPH_MAILBOX.firstMessageId,
  sourceAttachmentId: GRAPH_MAILBOX.attachmentId,
  sourcePartId: GRAPH_MAILBOX.attachmentId,
  endpoints: {
    attachment: GRAPH_ENDPOINTS.attachment,
    addFile: GRAPH_ENDPOINTS.addAttachment,
    sendDraft: GRAPH_ENDPOINTS.send,
  },
  answerDraftSend: (_request, match) => ({
    draftId: match[0].split('/').at(-2) ?? '',
    response: new Response(null, { status: StatusCodes.ACCEPTED }),
  }),
};

runDraftAttachmentRouteContract(OUTLOOK_ROUTE_VENDOR);

describe('Outlook draft saves through the API', () => {
  const draftId = GRAPH_MAILBOX.draftId;
  const client = createDraftRouteClient(OUTLOOK_ROUTE_VENDOR);

  beforeEach(resetDraftRouteState);

  async function openDraft(attachments: Parameters<typeof client.seedMailboxBackedDraft>[1] = []) {
    const { cookieHeader, accountId } = await client.connectMailbox();
    const id = await client.seedMailboxBackedDraft(accountId, attachments);
    return { cookieHeader, id };
  }

  test('deletes only the removed attachment and uploads nothing', async () => {
    graphDrafts.seed(draftId, { attachments: [REPORT, PHOTO] });
    const { cookieHeader, id } = await openDraft();
    const saved = await client.saveText(cookieHeader, id);
    const photoId = graphDrafts.find(draftId)?.attachments[1]?.id;

    await client.patchDraft(cookieHeader, id, {
      removedAttachmentIds: [saved.attachments[0]?.id],
      flush: true,
    });

    expect(graphDrafts.find(draftId)?.attachments.map((entry) => entry.id)).toEqual([
      photoId ?? '',
    ]);
    expect(vendorRequestsTo(GRAPH_ENDPOINTS.addAttachment)).toHaveLength(0);
  });

  test('keeps every attachment of the mailbox draft when an upload fails', async () => {
    graphDrafts.seed(draftId, { attachments: [REPORT, PHOTO] });
    const { cookieHeader, id } = await openDraft([client.forwardedEntry()]);
    failVendorEndpoint(GRAPH_ENDPOINTS.addAttachment, { status: 500 });

    const saved = await client.saveText(cookieHeader, id);

    expect(namesAndContents(graphDrafts.find(draftId))).toEqual(expected(REPORT, PHOTO));
    expect(listedFiles(saved)).toEqual([FORWARDED.filename]);
  });

  test('keeps an attached email and a cloud file link when the text changes', async () => {
    graphDrafts.seed(draftId, {
      attachments: [
        { ...NOTE, filename: 'Attached email', kind: 'item' },
        { ...NOTE, filename: 'Cloud file', kind: 'reference' },
      ],
    });
    const { cookieHeader, id } = await openDraft();

    const saved = await client.saveText(cookieHeader, id);

    expect(listedFiles(saved)).toEqual(['Attached email', 'Cloud file']);
    expect(graphDrafts.find(draftId)?.attachments.map((entry) => entry.kind)).toEqual([
      'item',
      'reference',
    ]);
  });
});
