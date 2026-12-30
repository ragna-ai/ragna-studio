// apps/api/test/email/contract/draft-attachment.scenarios.ts
//
// Shared scenarios for what `updateDraft` does to the attachments of a mailbox draft. Each
// vendor's contract test file runs them against the real adapter and the vendor HTTP fake.
import { createMailProvider } from '@repo/mail/provider';
import type { MailDraft, MailIntegrationId } from '@repo/mail/provider';
import {
  MAILBOX_ALICE,
  recordVendorSleep,
  resetProviderMocks,
  useRealMailProviders,
} from '@repo/testing';
import type { VendorDraft, VendorDraftStore } from '@repo/testing';
import { beforeEach, describe, expect, test } from 'bun:test';

export interface DraftContractVendor {
  name: string;
  integrationId: MailIntegrationId;
  draftId: string;
  drafts: VendorDraftStore;
  /** Makes the next write of a draft that keeps a file and adds one fail. */
  breakWrite: () => void;
}

export interface DraftFile {
  filename: string;
  mimeType: string;
  content: Buffer;
}

export const REPORT = {
  filename: 'report.pdf',
  mimeType: 'application/pdf',
  content: Buffer.from('%PDF-1.7 the report'),
};

export const PHOTO = {
  filename: 'photo.png',
  mimeType: 'image/png',
  content: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 255]),
};

export const NOTE = {
  filename: 'note.txt',
  mimeType: 'text/plain',
  content: Buffer.from('a note\r\nwith two lines'),
};

export const DRAFT_TEXT = {
  to: [{ address: MAILBOX_ALICE.address }],
  subject: 'New subject',
  html: '<p>New text</p>',
};

export function createRealMailProvider(integrationId: MailIntegrationId) {
  useRealMailProviders();
  return createMailProvider({
    integrationId,
    getAccessToken: () => Promise.resolve('access-token'),
    sleep: recordVendorSleep,
  });
}

export function namesAndContents(draft: VendorDraft | undefined): Array<[string, string]> {
  return (draft?.attachments ?? []).map((attachment) => [
    attachment.filename,
    attachment.content.toString('base64'),
  ]);
}

export function expected(...files: DraftFile[]): Array<[string, string]> {
  return files.map((file) => [file.filename, file.content.toString('base64')]);
}

export function listedNames(draft: MailDraft): string[] {
  return draft.body.attachments.map((attachment) => attachment.filename);
}

export function runDraftAttachmentContract(vendor: DraftContractVendor): void {
  const { drafts, draftId, integrationId } = vendor;

  describe(`${vendor.name} draft attachments`, () => {
    beforeEach(() => {
      resetProviderMocks();
      drafts.seed(draftId, { attachments: [REPORT, PHOTO] });
    });

    test('a text-only update keeps every attachment with its content', async () => {
      const provider = createRealMailProvider(integrationId);

      const updated = await provider.updateDraft(draftId, DRAFT_TEXT);

      expect(namesAndContents(drafts.find(draftId))).toEqual(expected(REPORT, PHOTO));
      expect(drafts.find(draftId)?.html).toContain('New text');
      expect(listedNames(updated)).toEqual(['report.pdf', 'photo.png']);
    });

    test('removes only the attachment it is told to remove', async () => {
      const provider = createRealMailProvider(integrationId);
      const { body } = await provider.getDraft(draftId);

      const updated = await provider.updateDraft(draftId, {
        ...DRAFT_TEXT,
        removeAttachments: body.attachments.slice(0, 1),
      });

      expect(namesAndContents(drafts.find(draftId))).toEqual(expected(PHOTO));
      expect(listedNames(updated)).toEqual(['photo.png']);
    });

    test('keeps an attachment the caller has never seen', async () => {
      const provider = createRealMailProvider(integrationId);
      const { body } = await provider.getDraft(draftId);
      drafts.seed(draftId, { attachments: [REPORT, PHOTO, NOTE] });

      await provider.updateDraft(draftId, {
        ...DRAFT_TEXT,
        removeAttachments: body.attachments.slice(1),
      });

      expect(namesAndContents(drafts.find(draftId))).toEqual(expected(REPORT, NOTE));
    });

    test('adds a new attachment next to the ones already there', async () => {
      const provider = createRealMailProvider(integrationId);

      const updated = await provider.updateDraft(draftId, { ...DRAFT_TEXT, attachments: [NOTE] });

      expect(namesAndContents(drafts.find(draftId))).toEqual(expected(REPORT, PHOTO, NOTE));
      expect(listedNames(updated)).toEqual(['report.pdf', 'photo.png', 'note.txt']);
    });

    test('repeated updates hold each attachment once', async () => {
      const provider = createRealMailProvider(integrationId);

      await provider.updateDraft(draftId, DRAFT_TEXT);
      await provider.updateDraft(draftId, DRAFT_TEXT);
      await provider.updateDraft(draftId, DRAFT_TEXT);

      expect(namesAndContents(drafts.find(draftId))).toEqual(expected(REPORT, PHOTO));
    });

    test('skips a removed attachment that is already gone', async () => {
      const provider = createRealMailProvider(integrationId);
      const { body } = await provider.getDraft(draftId);
      drafts.seed(draftId, { attachments: [PHOTO] });

      await provider.updateDraft(draftId, {
        ...DRAFT_TEXT,
        removeAttachments: body.attachments.slice(0, 1),
      });

      expect(namesAndContents(drafts.find(draftId))).toEqual(expected(PHOTO));
    });

    test('leaves the attachments as they were when the write fails', async () => {
      const provider = createRealMailProvider(integrationId);
      vendor.breakWrite();

      const update = provider.updateDraft(draftId, { ...DRAFT_TEXT, attachments: [NOTE] });

      await expect(update).rejects.toThrow();
      expect(namesAndContents(drafts.find(draftId))).toEqual(expected(REPORT, PHOTO));
    });
  });
}
