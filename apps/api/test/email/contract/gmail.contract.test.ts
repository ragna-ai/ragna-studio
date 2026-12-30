import {
  GMAIL_ENDPOINTS,
  GMAIL_MAILBOX,
  GMAIL_NOT_FOUND_BODY,
  failVendorEndpoint,
  gmailDrafts,
  resetProviderMocks,
  vendorRequestsTo,
} from '@repo/testing';
import type { VendorRequest } from '@repo/testing';
import { beforeEach, describe, expect, test } from 'bun:test';
import * as z from 'zod';
import { seedConnectedGmailAccount } from '../support/email-fixtures';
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
import { runDraftAttachmentRouteContract } from '../support/draft-attachment-route-contract';
import { runMailContract } from '../support/mail-contract';
import type { SentMessageSummary } from '../support/mail-contract';

const sendBodySchema = z.object({ raw: z.string() });
const draftBodySchema = z.object({ message: sendBodySchema });

function readMimeHeader(mime: string, name: string): string | null {
  const match = mime.match(new RegExp(`^${name}: (.*)$`, 'mi'));
  return match?.[1]?.trim() ?? null;
}

function readAddresses(raw: string, name: string): string[] {
  const value = readMimeHeader(Buffer.from(raw, 'base64url').toString('utf-8'), name);
  return value ? value.split(/,\s*/) : [];
}

function readSentMessage(): SentMessageSummary {
  const [request] = vendorRequestsTo(GMAIL_ENDPOINTS.send);
  const { raw } = sendBodySchema.parse(JSON.parse(request?.body ?? '{}'));
  const mime = Buffer.from(raw, 'base64url').toString('utf-8');

  return {
    subject: readMimeHeader(mime, 'Subject'),
    recipients: readAddresses(raw, 'To'),
    bcc: readAddresses(raw, 'Bcc'),
  };
}

function readSearchQuery(request: VendorRequest): string | null {
  return request.url.searchParams.get('q');
}

runMailContract({
  name: 'Gmail',
  seedMailbox: seedConnectedGmailAccount,
  mailbox: {
    emailAddress: GMAIL_MAILBOX.emailAddress,
    threadId: GMAIL_MAILBOX.threadId,
    firstMessageId: GMAIL_MAILBOX.firstMessageId,
    attachmentPartId: GMAIL_MAILBOX.attachmentPartId,
    draftId: GMAIL_MAILBOX.draftId,
  },
  endpoints: {
    thread: GMAIL_ENDPOINTS.thread,
    search: GMAIL_ENDPOINTS.threadList,
    star: GMAIL_ENDPOINTS.modify,
    send: GMAIL_ENDPOINTS.send,
    deleteDraft: GMAIL_ENDPOINTS.deleteDraft,
  },
  notFoundBody: GMAIL_NOT_FOUND_BODY,
  forbiddenRateLimitBodies: [
    {
      name: 'first reason',
      body: {
        error: { errors: [{ reason: 'userRateLimitExceeded' }], status: 'PERMISSION_DENIED' },
      },
    },
    {
      name: 'later reason',
      body: {
        error: {
          errors: [{ reason: 'forbidden' }, { reason: 'rateLimitExceeded' }],
          status: 'PERMISSION_DENIED',
        },
      },
    },
    {
      name: 'error details',
      body: {
        error: {
          status: 'PERMISSION_DENIED',
          details: [
            { '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: 'RATE_LIMIT_EXCEEDED' },
          ],
        },
      },
    },
  ],
  readSearchQuery,
  readSentMessage,
});

runDraftAttachmentContract({
  name: 'Gmail',
  integrationId: 'gmail',
  draftId: GMAIL_MAILBOX.draftId,
  drafts: gmailDrafts,
  breakWrite: () => failVendorEndpoint(GMAIL_ENDPOINTS.attachment, { status: 404 }),
});

runDraftAttachmentRouteContract({
  name: 'Gmail',
  seedMailbox: seedConnectedGmailAccount,
  drafts: gmailDrafts,
  draftId: GMAIL_MAILBOX.draftId,
  threadId: GMAIL_MAILBOX.threadId,
  sourceMessageId: GMAIL_MAILBOX.firstMessageId,
  sourceAttachmentId: GMAIL_MAILBOX.attachmentId,
  sourcePartId: GMAIL_MAILBOX.attachmentPartId,
  endpoints: {
    attachment: GMAIL_ENDPOINTS.attachment,
    // Gmail replaces the whole draft to add a file.
    addFile: GMAIL_ENDPOINTS.updateDraft,
    sendDraft: {
      method: 'POST',
      host: GMAIL_ENDPOINTS.send.host,
      path: /\/users\/me\/drafts\/send$/,
    },
  },
  answerDraftSend: (request) => ({
    draftId: z.object({ id: z.string() }).parse(JSON.parse(request.body ?? '{}')).id,
    response: Response.json({ id: 'sent-draft-message', threadId: GMAIL_MAILBOX.threadId }),
  }),
});

describe('Gmail draft attachments only', () => {
  const draftId = GMAIL_MAILBOX.draftId;

  beforeEach(() => resetProviderMocks());

  test('writes nothing when a kept attachment has no content to read', async () => {
    gmailDrafts.seed(draftId, { attachments: [REPORT] });
    failVendorEndpoint(GMAIL_ENDPOINTS.attachment, { status: 500 });

    const update = createRealMailProvider('gmail').updateDraft(draftId, DRAFT_TEXT);

    await expect(update).rejects.toThrow();
    expect(vendorRequestsTo(GMAIL_ENDPOINTS.updateDraft)).toHaveLength(0);
  });

  test('keeps the draft when replacing it fails', async () => {
    gmailDrafts.seed(draftId, { attachments: [REPORT] });
    failVendorEndpoint(GMAIL_ENDPOINTS.updateDraft, { status: 400 });

    const update = createRealMailProvider('gmail').updateDraft(draftId, {
      ...DRAFT_TEXT,
      attachments: [NOTE],
    });

    await expect(update).rejects.toThrow();
    expect(namesAndContents(gmailDrafts.find(draftId))).toEqual(expected(REPORT));
  });

  test('keeps a small attachment that carries its content in the part', async () => {
    gmailDrafts.seed(draftId, { attachments: [{ ...NOTE, contentInPart: true }] });

    await createRealMailProvider('gmail').updateDraft(draftId, DRAFT_TEXT);

    expect(namesAndContents(gmailDrafts.find(draftId))).toEqual(expected(NOTE));
    expect(vendorRequestsTo(GMAIL_ENDPOINTS.attachment)).toHaveLength(0);
  });

  test('lists and keeps an attached email without a filename', async () => {
    const content = Buffer.from('Subject: Attached\r\nFrom: a@example.test\r\n\r\nBody of it');
    gmailDrafts.seed(draftId, {
      attachments: [{ filename: '', mimeType: 'message/rfc822', content }],
    });
    const provider = createRealMailProvider('gmail');

    const before = await provider.getDraft(draftId);
    await provider.updateDraft(draftId, DRAFT_TEXT);

    expect(listedNames(before)).toEqual(['attached-message.eml']);
    expect(namesAndContents(gmailDrafts.find(draftId))).toEqual([
      ['attached-message.eml', content.toString('base64')],
    ]);
    expect(before.body.text).toBeNull();
  });

  test('lists and keeps an inline image without a filename', async () => {
    gmailDrafts.seed(draftId, {
      attachments: [{ ...PHOTO, filename: '', contentId: 'logo@example.test', inline: true }],
    });
    const provider = createRealMailProvider('gmail');

    const updated = await provider.updateDraft(draftId, DRAFT_TEXT);

    const [kept] = gmailDrafts.find(draftId)?.attachments ?? [];
    expect(kept?.content).toEqual(PHOTO.content);
    expect(kept?.contentId).toBe('logo@example.test');
    expect(kept?.inline).toBe(true);
    expect(listedNames(updated)).toEqual(['inline-image.png']);
  });

  test('keeps non-ASCII filenames and a contentId on an attachment that is not inline', async () => {
    const file = { ...REPORT, filename: 'Bericht für März.pdf', contentId: 'f_1' };
    gmailDrafts.seed(draftId, { attachments: [file] });

    await createRealMailProvider('gmail').updateDraft(draftId, DRAFT_TEXT);

    const [kept] = gmailDrafts.find(draftId)?.attachments ?? [];
    expect(kept?.filename).toBe(file.filename);
    expect(kept?.contentId).toBe('f_1');
    expect(kept?.inline).toBe(false);
  });

  test('removes one of two equal files by its part id', async () => {
    const other = { ...REPORT, content: Buffer.from('%PDF-1.7 the REPORT') };
    gmailDrafts.seed(draftId, { attachments: [REPORT, other] });
    const provider = createRealMailProvider('gmail');
    const { body } = await provider.getDraft(draftId);

    await provider.updateDraft(draftId, {
      ...DRAFT_TEXT,
      removeAttachments: body.attachments.slice(1),
    });

    expect(namesAndContents(gmailDrafts.find(draftId))).toEqual(expected(REPORT));
  });
});

describe('Gmail draft recipients', () => {
  const HIDDEN = 'hidden@example.test';

  beforeEach(() => resetProviderMocks());

  test('a new draft keeps its Bcc recipient', async () => {
    await createRealMailProvider('gmail').createDraft({
      ...DRAFT_TEXT,
      bcc: [{ address: HIDDEN }],
    });

    const [request] = vendorRequestsTo(GMAIL_ENDPOINTS.createDraft);
    const { message } = draftBodySchema.parse(JSON.parse(request?.body ?? '{}'));
    expect(readAddresses(message.raw, 'Bcc')).toEqual([HIDDEN]);
  });

  test('a saved draft keeps its Bcc recipient', async () => {
    gmailDrafts.seed(GMAIL_MAILBOX.draftId, { attachments: [REPORT] });

    await createRealMailProvider('gmail').updateDraft(GMAIL_MAILBOX.draftId, {
      ...DRAFT_TEXT,
      bcc: [{ address: HIDDEN }],
    });

    const [request] = vendorRequestsTo(GMAIL_ENDPOINTS.updateDraft);
    const { message } = draftBodySchema.parse(JSON.parse(request?.body ?? '{}'));
    expect(readAddresses(message.raw, 'Bcc')).toEqual([HIDDEN]);
  });
});
