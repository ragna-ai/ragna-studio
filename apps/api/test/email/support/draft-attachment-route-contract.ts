// apps/api/test/email/support/draft-attachment-route-contract.ts
//
// Shared scenarios for saving and sending a draft whose mailbox draft has attachments, run
// through the API against the real adapter and the vendor HTTP fake. Assertions read what is
// on the mailbox draft instead of counting vendor calls.
import { getEmailDraftById, updateEmailDraft } from '@repo/database';
import {
  failVendorEndpoint,
  MAILBOX_ALICE,
  MAILBOX_ATTACHMENT,
  overrideVendorRoute,
  resetProviderMocks,
  seedAuthenticatedUser,
  seedEmailDraft,
  seedEmailThreadWithMessage,
  truncateAllTables,
  useRealMailProviders,
} from '@repo/testing';
import type { VendorDraftStore, VendorEndpoint, VendorRequest } from '@repo/testing';
import { beforeEach, describe, expect, test } from 'bun:test';
import { StatusCodes } from 'http-status-codes';
import { app } from '../../../src/app';
import {
  expected,
  namesAndContents,
  NOTE,
  PHOTO,
  REPORT,
} from '../contract/draft-attachment.scenarios';
import type { DraftFile } from '../contract/draft-attachment.scenarios';
import { draftResponseSchema } from '../email-schemas';
import type { ConnectedGmailAccount, EmailAccount } from './email-fixtures';
import { resetEmailQueueMock } from './email-queue.mock';

export interface SentVendorDraft {
  draftId: string;
  response: Response;
}

export interface DraftRouteVendor {
  name: string;
  seedMailbox: (params: { userId: string; cookieHeader: string }) => Promise<ConnectedGmailAccount>;
  drafts: VendorDraftStore;
  draftId: string;
  threadId: string;
  /** The message whose attachment a forward carries over. */
  sourceMessageId: string;
  sourceAttachmentId: string;
  sourcePartId: string;
  endpoints: {
    /** Reads the content of an attachment. */
    attachment: VendorEndpoint;
    /** The write that puts a new file on an existing draft. */
    addFile: VendorEndpoint;
    sendDraft: VendorEndpoint;
  };
  /** Which draft a send request named, and the answer the vendor gives it. */
  answerDraftSend: (request: VendorRequest, match: RegExpMatchArray) => SentVendorDraft;
}

export const FORWARDED = {
  filename: MAILBOX_ATTACHMENT.filename,
  mimeType: MAILBOX_ATTACHMENT.mimeType,
  content: MAILBOX_ATTACHMENT.bytes,
};

export async function resetDraftRouteState(): Promise<void> {
  await truncateAllTables();
  resetProviderMocks();
  resetEmailQueueMock();
  useRealMailProviders();
}

export function createDraftRouteClient(vendor: DraftRouteVendor) {
  const { drafts, draftId } = vendor;

  async function connectMailbox() {
    const { userId, cookieHeader } = await seedAuthenticatedUser();
    const { accountId } = await vendor.seedMailbox({ userId, cookieHeader });
    return { cookieHeader, accountId };
  }

  /** A stored draft of a mailbox draft, its attachment list never read from the mailbox. */
  async function seedMailboxBackedDraft(
    accountId: EmailAccount['id'],
    attachments: Parameters<typeof seedEmailDraft>[0]['attachments'] = [],
  ) {
    const draft = await seedEmailDraft({
      accountId,
      to: [{ name: null, email: MAILBOX_ALICE.address }],
      subject: 'Draft subject',
      providerDraftId: draftId,
      attachments,
    });
    return draft.id;
  }

  function forwardedEntry() {
    return {
      id: crypto.randomUUID(),
      providerMessageId: vendor.sourceMessageId,
      providerAttachmentId: vendor.sourceAttachmentId,
      partId: vendor.sourcePartId,
      filename: FORWARDED.filename,
      mimeType: FORWARDED.mimeType,
      size: FORWARDED.content.byteLength,
      contentId: null,
      inline: false,
    };
  }

  async function patchDraft(cookieHeader: string, id: string, body: Record<string, unknown>) {
    const response = await app.request(`/email/draft/${id}`, {
      method: 'PATCH',
      headers: { cookie: cookieHeader, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    expect(response.status).toBe(StatusCodes.OK);
    return draftResponseSchema.parse(await response.json()).draft;
  }

  function saveText(cookieHeader: string, id: string, content = '<p>Edited text</p>') {
    return patchDraft(cookieHeader, id, { content, flush: true });
  }

  async function getDraft(cookieHeader: string, id: string) {
    const response = await app.request(`/email/draft/${id}`, {
      headers: { cookie: cookieHeader },
    });
    return draftResponseSchema.parse(await response.json()).draft;
  }

  function sendDraft(cookieHeader: string, id: string, files: DraftFile[] = []) {
    const form = new FormData();
    form.append('to', MAILBOX_ALICE.address);
    form.append('subject', 'Sent with files');
    form.append('html', '<p>Sent text</p>');
    for (const file of files) {
      form.append(
        'files',
        new File([new Uint8Array(file.content)], file.filename, { type: file.mimeType }),
      );
    }
    return app.request(`/email/draft/${id}/send`, {
      method: 'POST',
      headers: { cookie: cookieHeader },
      body: form,
    });
  }

  /** What each sent draft had attached at the moment it was sent. */
  function recordSentDrafts(): Array<Array<[string, string]>> {
    const sent: Array<Array<[string, string]>> = [];
    overrideVendorRoute({
      ...vendor.endpoints.sendDraft,
      respond: (request, match) => {
        const { draftId: sentId, response } = vendor.answerDraftSend(request, match);
        sent.push(namesAndContents(drafts.find(sentId)));
        drafts.delete(sentId);
        return response;
      },
    });
    return sent;
  }

  /** The next added file lands on the mailbox draft, but the answer to the write is an error. */
  function loseWriteResponse(file: DraftFile) {
    overrideVendorRoute(
      {
        ...vendor.endpoints.addFile,
        respond: () => {
          // Pushed, not seeded: the files already there keep their ids.
          drafts.find(draftId)?.attachments.push({ ...file, id: 'added-by-lost-write' });
          return Response.json({ error: { code: 'fakeFailure' } }, { status: 400 });
        },
      },
      { times: 1 },
    );
  }

  return {
    connectMailbox,
    seedMailboxBackedDraft,
    forwardedEntry,
    patchDraft,
    saveText,
    getDraft,
    sendDraft,
    recordSentDrafts,
    loseWriteResponse,
  };
}

export function listedFiles(draft: { attachments: Array<{ filename: string }> }): string[] {
  return draft.attachments.map((attachment) => attachment.filename);
}

export function runDraftAttachmentRouteContract(vendor: DraftRouteVendor): void {
  const { drafts, draftId } = vendor;
  const client = createDraftRouteClient(vendor);

  async function openMailboxDraft(files: DraftFile[]) {
    drafts.seed(draftId, { attachments: files });
    const { cookieHeader, accountId } = await client.connectMailbox();
    const id = await client.seedMailboxBackedDraft(accountId);
    return { cookieHeader, accountId, id };
  }

  async function openSavedDraft(files: DraftFile[]) {
    const opened = await openMailboxDraft(files);
    const saved = await client.saveText(opened.cookieHeader, opened.id);
    return { ...opened, saved };
  }

  async function openDraftWithForwardedFile(onMailboxDraft: DraftFile[]) {
    drafts.seed(draftId, { attachments: onMailboxDraft });
    const { cookieHeader, accountId } = await client.connectMailbox();
    const id = await client.seedMailboxBackedDraft(accountId, [client.forwardedEntry()]);
    return { cookieHeader, accountId, id };
  }

  describe(`${vendor.name} draft attachments through the API`, () => {
    beforeEach(resetDraftRouteState);

    test('saving a text edit keeps every attachment of the mailbox draft', async () => {
      const { cookieHeader, id } = await openMailboxDraft([REPORT, PHOTO]);

      const saved = await client.saveText(cookieHeader, id);

      expect(namesAndContents(drafts.find(draftId))).toEqual(expected(REPORT, PHOTO));
      expect(drafts.find(draftId)?.html).toContain('Edited text');
      expect(listedFiles(saved)).toEqual(['report.pdf', 'photo.png']);
    });

    test('removing an attachment takes only that one off the mailbox draft', async () => {
      const { cookieHeader, id, saved } = await openSavedDraft([REPORT, PHOTO]);

      const updated = await client.patchDraft(cookieHeader, id, {
        removedAttachmentIds: [saved.attachments[0]?.id],
        flush: true,
      });

      expect(namesAndContents(drafts.find(draftId))).toEqual(expected(PHOTO));
      expect(listedFiles(updated)).toEqual(['photo.png']);
    });

    test('ignores ids of attachments that are removed already or unknown', async () => {
      const { cookieHeader, id, saved } = await openSavedDraft([REPORT, PHOTO]);
      const removedAttachmentIds = [saved.attachments[0]?.id, 'unknown-id'];

      await client.patchDraft(cookieHeader, id, { removedAttachmentIds, flush: true });
      const updated = await client.patchDraft(cookieHeader, id, {
        removedAttachmentIds,
        flush: true,
      });

      expect(namesAndContents(drafts.find(draftId))).toEqual(expected(PHOTO));
      expect(listedFiles(updated)).toEqual(['photo.png']);
    });

    test('keeps a removal without flush until the next write to the mailbox', async () => {
      const { cookieHeader, id, saved } = await openSavedDraft([REPORT, PHOTO]);

      const removed = await client.patchDraft(cookieHeader, id, {
        removedAttachmentIds: [saved.attachments[0]?.id],
      });

      expect(listedFiles(removed)).toEqual(['photo.png']);
      expect(namesAndContents(drafts.find(draftId))).toEqual(expected(REPORT, PHOTO));
      await client.saveText(cookieHeader, id);
      expect(namesAndContents(drafts.find(draftId))).toEqual(expected(PHOTO));
    });

    test('removes the only attachment of a draft that has no text and no recipients', async () => {
      const { cookieHeader, id, saved } = await openSavedDraft([REPORT]);

      await client.patchDraft(cookieHeader, id, {
        to: [],
        content: '',
        removedAttachmentIds: [saved.attachments[0]?.id],
        flush: true,
      });

      expect(namesAndContents(drafts.find(draftId))).toEqual([]);
    });

    test('accepts the attachment list of an older client and ignores it', async () => {
      const { cookieHeader, id, saved } = await openSavedDraft([REPORT]);

      const updated = await client.patchDraft(cookieHeader, id, {
        content: '<p>From an old tab</p>',
        attachments: [{ providerMessageId: null, providerAttachmentId: 'old' }],
        flush: true,
      });

      expect(updated.attachments).toEqual(saved.attachments);
      expect(namesAndContents(drafts.find(draftId))).toEqual(expected(REPORT));
    });

    test('keeps and lists an attachment added in the mailbox since the last save', async () => {
      const { cookieHeader, id } = await openSavedDraft([REPORT, PHOTO]);
      drafts.seed(draftId, { attachments: [REPORT, PHOTO, NOTE] });

      const saved = await client.saveText(cookieHeader, id);

      expect(namesAndContents(drafts.find(draftId))).toEqual(expected(REPORT, PHOTO, NOTE));
      expect(listedFiles(saved)).toEqual(['report.pdf', 'photo.png', 'note.txt']);
    });

    test('keeps the mailbox draft as it was and the edits when a file cannot be copied', async () => {
      const { cookieHeader, id } = await openDraftWithForwardedFile([REPORT]);
      failVendorEndpoint(vendor.endpoints.attachment, { status: 404 });

      const saved = await client.saveText(cookieHeader, id);

      expect(saved.content).toBe('<p>Edited text</p>');
      expect(listedFiles(saved)).toEqual([FORWARDED.filename]);
      expect(namesAndContents(drafts.find(draftId))).toEqual(expected(REPORT));
    });

    test('holds each forwarded attachment once after several saves', async () => {
      const { cookieHeader, accountId } = await client.connectMailbox();
      const thread = await seedEmailThreadWithMessage({
        accountId,
        providerThreadId: vendor.threadId,
        providerMessageId: vendor.sourceMessageId,
      });
      const response = await app.request('/email/draft', {
        method: 'POST',
        headers: { cookie: cookieHeader, 'content-type': 'application/json' },
        body: JSON.stringify({
          kind: 'forward',
          threadId: thread.thread.id,
          replyToMessageId: thread.messageId,
        }),
      });
      const { draft } = draftResponseSchema.parse(await response.json());

      await client.patchDraft(cookieHeader, draft.id, {
        to: [{ name: null, email: MAILBOX_ALICE.address }],
        flush: true,
      });
      await client.saveText(cookieHeader, draft.id, '<p>Second</p>');
      const saved = await client.saveText(cookieHeader, draft.id, '<p>Third</p>');

      expect(namesAndContents(drafts.find(saved.providerDraftId ?? ''))).toEqual(
        expected(FORWARDED),
      );
      expect(listedFiles(saved)).toEqual([FORWARDED.filename]);
    });

    test('does not add a forwarded attachment that is on the mailbox draft already', async () => {
      const { cookieHeader, id } = await openDraftWithForwardedFile([FORWARDED]);

      const saved = await client.saveText(cookieHeader, id);

      expect(namesAndContents(drafts.find(draftId))).toEqual(expected(FORWARDED));
      expect(listedFiles(saved)).toEqual([FORWARDED.filename]);
    });

    test('adds nothing twice after the response to a write got lost', async () => {
      const { cookieHeader, id } = await openSavedDraft([REPORT]);
      await updateStoredForward(cookieHeader, id);
      client.loseWriteResponse(FORWARDED);

      await client.saveText(cookieHeader, id, '<p>Lost</p>');
      const saved = await client.saveText(cookieHeader, id, '<p>Again</p>');

      expect(namesAndContents(drafts.find(draftId))).toEqual(expected(REPORT, FORWARDED));
      expect(listedFiles(saved)).toEqual(['report.pdf', FORWARDED.filename]);
    });

    test('removes a forwarded attachment that a lost write left on the mailbox draft', async () => {
      const { cookieHeader, id } = await openSavedDraft([REPORT]);
      const forwardedId = await updateStoredForward(cookieHeader, id);
      client.loseWriteResponse(FORWARDED);
      await client.saveText(cookieHeader, id, '<p>Lost</p>');

      const saved = await client.patchDraft(cookieHeader, id, {
        removedAttachmentIds: [forwardedId],
        flush: true,
      });

      expect(namesAndContents(drafts.find(draftId))).toEqual(expected(REPORT));
      expect(listedFiles(saved)).toEqual(['report.pdf']);
    });

    // Same name, type and length as the forwarded file, so only the content tells them apart.
    const ownFile = { ...FORWARDED, content: Buffer.alloc(FORWARDED.content.byteLength, 'x') };

    test('keeps a file of the same name when a removed forwarded one never got written', async () => {
      const { cookieHeader, id } = await openSavedDraft([ownFile]);
      const forwardedId = await updateStoredForward(cookieHeader, id);
      failVendorEndpoint(vendor.endpoints.addFile, { status: 400, times: 1 });
      await client.saveText(cookieHeader, id, '<p>Failed</p>');

      const saved = await client.patchDraft(cookieHeader, id, {
        removedAttachmentIds: [forwardedId],
        flush: true,
      });

      expect(namesAndContents(drafts.find(draftId))).toEqual(expected(ownFile));
      expect(listedFiles(saved)).toEqual([ownFile.filename]);
    });

    test('takes off only the forwarded one of two files of the same name after a lost write', async () => {
      const { cookieHeader, id } = await openSavedDraft([ownFile]);
      const forwardedId = await updateStoredForward(cookieHeader, id);
      client.loseWriteResponse(FORWARDED);
      await client.saveText(cookieHeader, id, '<p>Lost</p>');

      const saved = await client.patchDraft(cookieHeader, id, {
        removedAttachmentIds: [forwardedId],
        flush: true,
      });

      expect(namesAndContents(drafts.find(draftId))).toEqual(expected(ownFile));
      expect(listedFiles(saved)).toEqual([ownFile.filename]);
    });

    test('sends the attachments of the mailbox draft plus the uploaded files', async () => {
      const { cookieHeader, id } = await openMailboxDraft([REPORT, PHOTO]);
      const sent = client.recordSentDrafts();

      const response = await client.sendDraft(cookieHeader, id, [NOTE]);

      expect(response.status).toBe(StatusCodes.CREATED);
      expect(sent).toEqual([expected(REPORT, PHOTO, NOTE)]);
    });

    test('sends nothing and reports an error when a file cannot be copied', async () => {
      const { cookieHeader, id } = await openDraftWithForwardedFile([REPORT]);
      const sent = client.recordSentDrafts();
      failVendorEndpoint(vendor.endpoints.attachment, { status: 404 });

      const response = await client.sendDraft(cookieHeader, id, [NOTE]);

      expect(response.status).toBe(StatusCodes.INTERNAL_SERVER_ERROR);
      expect(sent).toEqual([]);
      expect(namesAndContents(drafts.find(draftId))).toEqual(expected(REPORT));
      expect((await client.getDraft(cookieHeader, id)).status).toBe('ready');
    });

    test('counts the files on the mailbox draft against the size limit of a send', async () => {
      const halfTheLimit = Buffer.alloc(13 * 1024 * 1024, 1);
      const { cookieHeader, id } = await openMailboxDraft([{ ...REPORT, content: halfTheLimit }]);
      const sent = client.recordSentDrafts();

      const response = await client.sendDraft(cookieHeader, id, [
        { ...NOTE, content: halfTheLimit },
      ]);

      expect(response.status).toBe(StatusCodes.BAD_REQUEST);
      expect(sent).toEqual([]);
    });

    test('sends each file once when a failed send is repeated', async () => {
      const { cookieHeader, id } = await openMailboxDraft([REPORT]);
      const sent = client.recordSentDrafts();
      failVendorEndpoint(vendor.endpoints.sendDraft, { status: 400, times: 1 });

      const failed = await client.sendDraft(cookieHeader, id, [NOTE]);

      expect(failed.status).toBe(StatusCodes.INTERNAL_SERVER_ERROR);
      expect(namesAndContents(drafts.find(draftId))).toEqual(expected(REPORT));
      expect(listedFiles(await client.getDraft(cookieHeader, id))).toEqual(['report.pdf']);

      const response = await client.sendDraft(cookieHeader, id, [NOTE]);

      expect(response.status).toBe(StatusCodes.CREATED);
      expect(sent).toEqual([expected(REPORT, NOTE)]);
    });

    test('takes the uploaded file off again when the response to the save got lost', async () => {
      const { cookieHeader, id } = await openMailboxDraft([REPORT]);
      const sent = client.recordSentDrafts();
      client.loseWriteResponse(NOTE);

      const failed = await client.sendDraft(cookieHeader, id, [NOTE]);

      expect(failed.status).toBe(StatusCodes.INTERNAL_SERVER_ERROR);
      expect(namesAndContents(drafts.find(draftId))).toEqual(expected(REPORT));
      await client.sendDraft(cookieHeader, id, [NOTE]);
      expect(sent).toEqual([expected(REPORT, NOTE)]);
    });
  });

  // A forward entry that is not written yet, next to what the draft holds already.
  async function updateStoredForward(cookieHeader: string, id: string): Promise<string> {
    const current = await client.getDraft(cookieHeader, id);
    const stored = await getEmailDraftById({ id, accountId: current.accountId });
    const forwarded = client.forwardedEntry();
    await updateEmailDraft({
      id,
      accountId: current.accountId,
      attachments: [...(stored?.attachments ?? []), forwarded],
    });
    return forwarded.id;
  }
}
