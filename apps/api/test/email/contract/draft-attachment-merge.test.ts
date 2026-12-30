import {
  findDraftAttachment,
  mergeDraftAttachments,
  toMailAttachmentMeta,
} from '@repo/mail/provider';
import type { MailAttachmentMeta, StoredDraftAttachment } from '@repo/mail/provider';
import { describe, expect, test } from 'bun:test';

function onMailboxDraft(overrides: Partial<MailAttachmentMeta> = {}): MailAttachmentMeta {
  return {
    partId: '1',
    attachmentId: 'vendor-1',
    filename: 'report.pdf',
    mimeType: 'application/pdf',
    size: 100,
    inline: false,
    ...overrides,
  };
}

function stored(overrides: Partial<StoredDraftAttachment> = {}): StoredDraftAttachment {
  return {
    id: 'own-1',
    providerMessageId: null,
    providerAttachmentId: 'vendor-1',
    partId: '1',
    filename: 'report.pdf',
    mimeType: 'application/pdf',
    size: 100,
    contentId: null,
    inline: false,
    ...overrides,
  };
}

const PENDING = stored({
  id: 'own-pending',
  providerMessageId: 'source-message',
  providerAttachmentId: 'source-attachment',
  filename: 'forwarded.png',
  mimeType: 'image/png',
  size: 50,
});

const NOTHING = { attachments: [], removedAttachments: [] };

describe('matching a draft attachment', () => {
  const first = onMailboxDraft();
  const second = onMailboxDraft({ attachmentId: 'vendor-2', partId: '2' });

  test('matches by attachment id before anything else', () => {
    const wanted = onMailboxDraft({ attachmentId: 'vendor-2', filename: 'renamed.pdf' });

    expect(findDraftAttachment(wanted, [first, second])).toBe(second);
  });

  test('matches by part id, name, type and size when the id changed', () => {
    const wanted = onMailboxDraft({ attachmentId: 'stale', partId: '2' });

    expect(findDraftAttachment(wanted, [first, second])).toBe(second);
  });

  test('matches by name, type and size when exactly one fits', () => {
    const wanted = onMailboxDraft({ attachmentId: 'stale', partId: '9' });

    expect(findDraftAttachment(wanted, [first])).toBe(first);
    expect(findDraftAttachment(wanted, [first, second])).toBeUndefined();
  });

  test('never matches two empty attachment ids', () => {
    const wanted = onMailboxDraft({ attachmentId: '', filename: 'a.txt' });

    expect(findDraftAttachment(wanted, [onMailboxDraft({ attachmentId: '' })])).toBeUndefined();
  });
});

describe('merging a mailbox draft into the stored attachments', () => {
  test('keeps the id of a known entry and takes the rest from the mailbox', () => {
    const [merged] = mergeDraftAttachments(
      { attachments: [stored()], removedAttachments: [] },
      [onMailboxDraft({ attachmentId: 'vendor-new' })],
      { localChanges: 'unwritten' },
    );

    expect(merged).toEqual(stored({ providerAttachmentId: 'vendor-new' }));
  });

  test('gives an unknown attachment a new id', () => {
    const [merged] = mergeDraftAttachments(NOTHING, [onMailboxDraft()], {
      localChanges: 'unwritten',
    });

    expect(merged?.id).toBeString();
    expect(merged?.providerMessageId).toBeNull();
    expect(merged?.providerAttachmentId).toBe('vendor-1');
  });

  test('drops entries that left the mailbox draft and keeps those not written yet', () => {
    const merged = mergeDraftAttachments(
      { attachments: [stored(), PENDING], removedAttachments: [] },
      [],
      { localChanges: 'unwritten' },
    );

    expect(merged).toEqual([PENDING]);
  });

  test('leaves out what the user removed', () => {
    const merged = mergeDraftAttachments(
      { attachments: [], removedAttachments: [stored()] },
      [onMailboxDraft()],
      { localChanges: 'unwritten' },
    );

    expect(merged).toEqual([]);
  });

  test('takes an entry of the same name and type as written when it may be', () => {
    const merged = mergeDraftAttachments(
      { attachments: [PENDING], removedAttachments: [] },
      [onMailboxDraft({ filename: 'forwarded.png', mimeType: 'image/png', size: 180 })],
      { localChanges: 'maybe-written' },
    );

    expect(merged.map((entry) => [entry.id, entry.providerMessageId, entry.size])).toEqual([
      ['own-pending', null, 180],
    ]);
  });

  test('keeps an entry that may not be written after all', () => {
    const merged = mergeDraftAttachments({ attachments: [PENDING], removedAttachments: [] }, [], {
      localChanges: 'maybe-written',
    });

    expect(merged).toEqual([PENDING]);
  });

  test('trusts the mailbox draft after a write', () => {
    const merged = mergeDraftAttachments(
      { attachments: [PENDING], removedAttachments: [stored()] },
      [onMailboxDraft()],
      { localChanges: 'written' },
    );

    expect(merged.map((entry) => [entry.filename, entry.providerMessageId])).toEqual([
      ['report.pdf', null],
    ]);
  });

  test('turns a stored entry back into the contract shape', () => {
    expect(toMailAttachmentMeta(stored())).toEqual(onMailboxDraft());
  });
});
