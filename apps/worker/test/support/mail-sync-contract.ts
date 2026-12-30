// apps/worker/test/support/mail-sync-contract.ts
//
// Sync scenarios every mail vendor must pass, run through the sync processor against the
// real adapter and the vendor HTTP fake. Each vendor's contract test file calls
// runMailSyncContract once.
import type { EmailDraft, EmailDraftAttachment, EmailIntegrationId } from '@repo/database';
import {
  createEmailDraft,
  db,
  getEmailAccountById,
  getEmailDraftByProviderDraftId,
  getEmailThreadByProviderThreadId,
  listEmailMessagesByThreadId,
  sql,
  updateEmailDraft,
} from '@repo/database';
import { EMAIL_SYNC_JOB } from '@repo/queue';
import {
  MAILBOX_FIRST_MESSAGE,
  MAILBOX_NEW_MESSAGE,
  resetProviderMocks,
  truncateAllTables,
  useRealMailProviders,
} from '@repo/testing';
import type { VendorDraftStore } from '@repo/testing';
import { beforeEach, describe, expect, test } from 'bun:test';
import { processEmailSyncJob } from '../../src/processors/email-sync.processor';
import { seedMailUser } from './email-fixtures';
import { buildJob } from './job';

export interface MailSyncContractVendor {
  name: string;
  integrationId: EmailIntegrationId;
  threadId: string;
  newMessageId: string;
  /** The cursor the vendor hands out on a fresh sync. */
  initialCursor: string;
  isInitialCursor: (cursor: string | null) => boolean;
  isAdvancedCursor: (cursor: string | null) => boolean;
  /** Makes the vendor reject the next incremental sync as an expired cursor. */
  expireCursor: () => void;
  /** Makes the vendor reject the token on the first call of an incremental sync. */
  rejectToken: () => void;
  draftId: string;
  drafts: VendorDraftStore;
  /** The size the vendor reports for an attachment with this content. */
  attachmentSize: (content: Buffer) => number;
  /** How often the whole draft was read, as opposed to listed. */
  countDraftReads: () => number;
}

const REPORT = {
  filename: 'report.pdf',
  mimeType: 'application/pdf',
  content: Buffer.from('%PDF-1.7 the report'),
};

const PHOTO = {
  filename: 'photo.png',
  mimeType: 'image/png',
  content: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 255]),
};

const NOTE = {
  filename: 'note.txt',
  mimeType: 'text/plain',
  content: Buffer.from('a note'),
};

// Both vendor fakes date their drafts in October 2026.
const BEFORE_MAILBOX_DATE = new Date('2026-01-01T00:00:00.000Z');
const AFTER_MAILBOX_DATE = new Date('2026-11-01T00:00:00.000Z');

function listedNames(attachments: readonly EmailDraftAttachment[] | undefined): string[] {
  return (attachments ?? []).map((attachment) => attachment.filename);
}

/** Makes the mailbox draft count as newer than the stored one on the next sync. */
async function dateBeforeMailbox(draft: EmailDraft): Promise<void> {
  const updatedAt = BEFORE_MAILBOX_DATE.toISOString();
  await db.execute(sql`update email_drafts set updated_at = ${updatedAt} where id = ${draft.id}`);
}

function syncJob(accountId: string) {
  return buildJob({ name: EMAIL_SYNC_JOB, data: { accountId } });
}

export function runMailSyncContract(vendor: MailSyncContractVendor): void {
  describe(`mail sync contract: ${vendor.name}`, () => {
    beforeEach(async () => {
      await truncateAllTables();
      resetProviderMocks();
      useRealMailProviders();
    });

    async function loadThreadMessages(accountId: string) {
      const thread = await getEmailThreadByProviderThreadId({
        accountId,
        providerThreadId: vendor.threadId,
      });
      return listEmailMessagesByThreadId({ threadId: thread?.id ?? '' });
    }

    test('the first sync imports the recent thread and stores the vendor cursor', async () => {
      const { account } = await seedMailUser({ integrationId: vendor.integrationId });

      await processEmailSyncJob(syncJob(account.id));

      const messages = await loadThreadMessages(account.id);
      expect(messages.map((message) => message.subject)).toContain(MAILBOX_FIRST_MESSAGE.subject);
      const stored = await getEmailAccountById({ id: account.id });
      expect(stored?.syncState).toBe('idle');
      expect(vendor.isInitialCursor(stored?.syncCursor ?? null)).toBe(true);
    });

    test('an incremental sync imports the new message and advances the cursor', async () => {
      const { account } = await seedMailUser({
        integrationId: vendor.integrationId,
        syncCursor: vendor.initialCursor,
      });

      await processEmailSyncJob(syncJob(account.id));

      const messages = await loadThreadMessages(account.id);
      const imported = messages.find(
        (message) => message.providerMessageId === vendor.newMessageId,
      );
      expect(imported?.subject).toBe(MAILBOX_NEW_MESSAGE.subject);
      expect(imported?.isUnread).toBe(true);
      const stored = await getEmailAccountById({ id: account.id });
      expect(vendor.isAdvancedCursor(stored?.syncCursor ?? null)).toBe(true);
    });

    test('an expired cursor falls back to a full resync with a fresh cursor', async () => {
      const { account } = await seedMailUser({
        integrationId: vendor.integrationId,
        syncCursor: vendor.initialCursor,
      });
      vendor.expireCursor();

      await processEmailSyncJob(syncJob(account.id));

      const messages = await loadThreadMessages(account.id);
      expect(messages.map((message) => message.subject)).toContain(MAILBOX_FIRST_MESSAGE.subject);
      const stored = await getEmailAccountById({ id: account.id });
      expect(stored?.syncState).toBe('idle');
      expect(vendor.isInitialCursor(stored?.syncCursor ?? null)).toBe(true);
    });

    test('a token the vendor rejects marks the mailbox for reconnect', async () => {
      const { account } = await seedMailUser({
        integrationId: vendor.integrationId,
        syncCursor: vendor.initialCursor,
      });
      vendor.rejectToken();

      await expect(processEmailSyncJob(syncJob(account.id))).rejects.toThrow('API error 401');

      const stored = await getEmailAccountById({ id: account.id });
      expect(stored?.syncState).toBe('reauth_required');
      expect(stored?.syncCursor).toBe(vendor.initialCursor);
    });

    describe('draft attachments', () => {
      async function loadDraft(accountId: string): Promise<EmailDraft> {
        const draft = await getEmailDraftByProviderDraftId({
          providerDraftId: vendor.draftId,
          accountId,
        });
        if (!draft) throw new Error('The mailbox draft was not synced');
        return draft;
      }

      async function syncMailboxDraft() {
        const { account } = await seedMailUser({ integrationId: vendor.integrationId });
        vendor.drafts.seed(vendor.draftId, { attachments: [REPORT, PHOTO] });
        await processEmailSyncJob(syncJob(account.id));
        const draft = await loadDraft(account.id);
        return { account, draft };
      }

      /** A draft as imported before attachment lists were read from the mailbox. */
      async function seedUnsyncedDraft(params: {
        updatedAt: Date;
        attachments?: EmailDraftAttachment[];
      }) {
        const { account } = await seedMailUser({ integrationId: vendor.integrationId });
        vendor.drafts.seed(vendor.draftId, {
          subject: 'Mailbox subject',
          html: '<p>Mailbox text</p>',
          attachments: [REPORT, PHOTO],
        });
        await createEmailDraft({
          accountId: account.id,
          origin: 'user',
          kind: 'new',
          status: 'ready',
          providerDraftId: vendor.draftId,
          to: [{ email: 'kept@example.test', name: null }],
          subject: 'Edited subject',
          content: 'Edited in the app',
          attachments: params.attachments ?? [],
          updatedAt: params.updatedAt,
        });
        return account;
      }

      test('the first sync lists each attachment with its name and size', async () => {
        const { draft } = await syncMailboxDraft();

        expect(draft.attachments.map(({ filename, size }) => ({ filename, size }))).toEqual([
          { filename: REPORT.filename, size: vendor.attachmentSize(REPORT.content) },
          { filename: PHOTO.filename, size: vendor.attachmentSize(PHOTO.content) },
        ]);
        expect(draft.attachmentsSyncedAt).not.toBeNull();
      });

      test('attachments added and removed in the mailbox update the list', async () => {
        const { account, draft } = await syncMailboxDraft();
        await dateBeforeMailbox(draft);
        vendor.drafts.seed(vendor.draftId, { attachments: [PHOTO, NOTE] });

        await processEmailSyncJob(syncJob(account.id));

        const stored = await loadDraft(account.id);
        expect(listedNames(stored.attachments)).toEqual([PHOTO.filename, NOTE.filename]);
      });

      test('a draft imported without its list gets it and keeps its edited text', async () => {
        const account = await seedUnsyncedDraft({ updatedAt: AFTER_MAILBOX_DATE });

        await processEmailSyncJob(syncJob(account.id));

        const stored = await loadDraft(account.id);
        expect(listedNames(stored.attachments)).toEqual([REPORT.filename, PHOTO.filename]);
        expect(stored.attachmentsSyncedAt).not.toBeNull();
        expect(stored.content).toBe('Edited in the app');
        expect(stored.subject).toBe('Edited subject');
        expect(stored.to).toEqual([{ email: 'kept@example.test', name: null }]);
      });

      test.each([
        ['older', AFTER_MAILBOX_DATE],
        ['newer', BEFORE_MAILBOX_DATE],
      ])(
        'an entry already on an %s mailbox draft is listed once on the first read',
        async (_mailboxAge, updatedAt) => {
          const forwarded: EmailDraftAttachment = {
            id: crypto.randomUUID(),
            providerMessageId: 'forwarded-message',
            providerAttachmentId: 'forwarded-attachment',
            partId: '1',
            filename: REPORT.filename,
            mimeType: REPORT.mimeType,
            size: REPORT.content.byteLength,
            contentId: null,
            inline: false,
          };
          const account = await seedUnsyncedDraft({ updatedAt, attachments: [forwarded] });

          await processEmailSyncJob(syncJob(account.id));

          const stored = await loadDraft(account.id);
          expect(listedNames(stored.attachments)).toEqual([REPORT.filename, PHOTO.filename]);
          expect(stored.attachments[0]?.id).toBe(forwarded.id);
        },
      );

      test('a removed attachment still on the mailbox draft does not come back', async () => {
        const { account, draft } = await syncMailboxDraft();
        await updateEmailDraft({
          id: draft.id,
          accountId: account.id,
          attachments: draft.attachments.slice(1),
          removedAttachments: draft.attachments.slice(0, 1),
        });
        await dateBeforeMailbox(draft);

        await processEmailSyncJob(syncJob(account.id));

        const stored = await loadDraft(account.id);
        expect(listedNames(stored.attachments)).toEqual([PHOTO.filename]);
        expect(listedNames(stored.removedAttachments)).toEqual([REPORT.filename]);
      });

      const QUOTE = {
        quotedHtml: '<blockquote><p>Quoted body.</p></blockquote>',
        quotedText: 'Quoted body.',
      };

      function storedQuote({ quotedHtml, quotedText }: EmailDraft) {
        return { quotedHtml, quotedText };
      }

      /** A synced draft whose original message is still stored apart from the text. */
      async function syncQuotingDraft() {
        const { account, draft } = await syncMailboxDraft();
        await updateEmailDraft({ id: draft.id, accountId: account.id, ...QUOTE });
        return { account, draft };
      }

      test('a newer mailbox edit holds the original, so the stored quote is cleared', async () => {
        const { account, draft } = await syncQuotingDraft();
        await dateBeforeMailbox(draft);

        await processEmailSyncJob(syncJob(account.id));

        const stored = await loadDraft(account.id);
        expect(storedQuote(stored)).toEqual({ quotedHtml: null, quotedText: null });
      });

      test('a mailbox draft that is not newer keeps the stored quote', async () => {
        const { account } = await syncQuotingDraft();

        await processEmailSyncJob(syncJob(account.id));

        const stored = await loadDraft(account.id);
        expect(storedQuote(stored)).toEqual(QUOTE);
      });

      test('reading a missing attachment list keeps the stored quote', async () => {
        const account = await seedUnsyncedDraft({ updatedAt: AFTER_MAILBOX_DATE });
        const draft = await loadDraft(account.id);
        await updateEmailDraft({ id: draft.id, accountId: account.id, ...QUOTE });

        await processEmailSyncJob(syncJob(account.id));

        const stored = await loadDraft(account.id);
        expect(stored.attachmentsSyncedAt).not.toBeNull();
        expect(storedQuote(stored)).toEqual(QUOTE);
      });

      test('a synced list causes no further read of an unchanged draft', async () => {
        const { account } = await syncMailboxDraft();

        await processEmailSyncJob(syncJob(account.id));

        expect(vendor.countDraftReads()).toBe(1);
      });

      test('attachments keep their ids across syncs', async () => {
        const { account, draft } = await syncMailboxDraft();
        await dateBeforeMailbox(draft);

        await processEmailSyncJob(syncJob(account.id));

        const stored = await loadDraft(account.id);
        expect(stored.attachments.map((attachment) => attachment.id)).toEqual(
          draft.attachments.map((attachment) => attachment.id),
        );
        expect(vendor.countDraftReads()).toBe(2);
      });
    });
  });
}
