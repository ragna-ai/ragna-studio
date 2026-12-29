// packages/mail/src/provider/draft-attachments.ts
//
// What a mailbox draft and the stored state say about a draft's attachments. The mailbox
// draft is the source of truth; the stored state adds our ids and the changes not written yet.

import type { MailAttachmentMeta } from './mail-provider';

/** What identifies an attachment on a mailbox draft. */
export type MailAttachmentRef = Pick<
  MailAttachmentMeta,
  'attachmentId' | 'partId' | 'filename' | 'mimeType' | 'size'
>;

/** An attachment as the database keeps it on an email draft. */
export interface StoredDraftAttachment {
  /** Ours, stable across writes. */
  id: string;
  /** Set: not on the mailbox draft yet, copy it from this message. Null: on the mailbox draft. */
  providerMessageId: string | null;
  providerAttachmentId: string;
  partId: string;
  filename: string;
  mimeType: string;
  size: number;
  contentId: string | null;
  inline: boolean;
}

export interface StoredDraftAttachments {
  attachments: readonly StoredDraftAttachment[];
  removedAttachments: readonly StoredDraftAttachment[];
}

/**
 * Whether the stored changes (entries not written yet, removals) are on the mailbox draft.
 * `maybe-written` is for a list that was never read from the mailbox draft.
 */
export type LocalDraftChanges = 'unwritten' | 'maybe-written' | 'written';

export interface MergeDraftAttachmentsOptions {
  localChanges: LocalDraftChanges;
}

function sameFile(a: MailAttachmentRef, b: MailAttachmentRef): boolean {
  return a.filename === b.filename && a.mimeType === b.mimeType && a.size === b.size;
}

/**
 * The candidate that is the wanted attachment: by id (stable for Outlook), else by part id and
 * file, else by file when only one fits. Gmail can issue new attachment ids on every read.
 */
export function findDraftAttachment<T extends MailAttachmentRef>(
  wanted: MailAttachmentRef,
  candidates: readonly T[],
): T | undefined {
  const byId = candidates.find(
    (candidate) => wanted.attachmentId && candidate.attachmentId === wanted.attachmentId,
  );
  if (byId) return byId;

  const alike = candidates.filter((candidate) => sameFile(candidate, wanted));
  const byPart = alike.find((candidate) => candidate.partId === wanted.partId);
  if (byPart) return byPart;

  return alike.length === 1 ? alike[0] : undefined;
}

/** The attachments without the excluded ones. Each excluded one takes out at most one. */
export function excludeDraftAttachments<T extends MailAttachmentRef>(
  attachments: readonly T[],
  excluded: readonly MailAttachmentRef[],
): T[] {
  const rest = [...attachments];
  for (const wanted of excluded) {
    const found = findDraftAttachment(wanted, rest);
    if (found) rest.splice(rest.indexOf(found), 1);
  }
  return rest;
}

export function toMailAttachmentMeta(stored: StoredDraftAttachment): MailAttachmentMeta {
  return {
    partId: stored.partId,
    attachmentId: stored.providerAttachmentId,
    filename: stored.filename,
    mimeType: stored.mimeType,
    size: stored.size,
    ...(stored.contentId ? { contentId: stored.contentId } : {}),
    inline: stored.inline,
  };
}

function toStoredDraftAttachment(meta: MailAttachmentMeta, id: string): StoredDraftAttachment {
  return {
    id,
    providerMessageId: null,
    providerAttachmentId: meta.attachmentId,
    partId: meta.partId,
    filename: meta.filename,
    mimeType: meta.mimeType,
    size: meta.size,
    contentId: meta.contentId ?? null,
    inline: meta.inline,
  };
}

/**
 * The list to store: what is on the mailbox draft, minus removed ones, plus entries not written
 * yet. Entries that were already known keep their id.
 */
export function mergeDraftAttachments(
  { attachments, removedAttachments }: StoredDraftAttachments,
  onMailboxDraft: readonly MailAttachmentMeta[],
  { localChanges }: MergeDraftAttachmentsOptions,
): StoredDraftAttachment[] {
  const removed = localChanges === 'written' ? [] : removedAttachments.map(toMailAttachmentMeta);
  const present = excludeDraftAttachments(onMailboxDraft, removed);
  const ids = new Map<MailAttachmentMeta, string>();
  let unclaimed = present;
  const claim = (meta: MailAttachmentMeta, id: string) => {
    ids.set(meta, id);
    unclaimed = unclaimed.filter((candidate) => candidate !== meta);
  };

  for (const entry of attachments.filter((candidate) => candidate.providerMessageId === null)) {
    const found = findDraftAttachment(toMailAttachmentMeta(entry), unclaimed);
    if (found) claim(found, entry.id);
  }

  const notWritten: StoredDraftAttachment[] = [];
  for (const entry of attachments.filter((candidate) => candidate.providerMessageId !== null)) {
    // Name and type only: Outlook reports another size than the one of the file it was given.
    const found =
      localChanges === 'unwritten'
        ? undefined
        : unclaimed.find(
            (meta) => meta.filename === entry.filename && meta.mimeType === entry.mimeType,
          );
    if (found) {
      claim(found, entry.id);
    } else if (localChanges !== 'written') {
      notWritten.push(entry);
    }
  }

  return present
    .map((meta) => toStoredDraftAttachment(meta, ids.get(meta) ?? crypto.randomUUID()))
    .concat(notWritten);
}
