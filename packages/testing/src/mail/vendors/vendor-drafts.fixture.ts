// Lets a test read back the mailbox draft.

export interface VendorDraftAttachment {
  filename: string;
  mimeType: string;
  content: Buffer;
  contentId?: string;
  inline?: boolean;
  /** Outlook only: neither an attached email nor a cloud link has content. */
  kind?: 'file' | 'item' | 'reference';
  /** Gmail only: the part has no attachment id. */
  contentInPart?: boolean;
}

export interface SavedVendorDraftAttachment extends VendorDraftAttachment {
  id: string;
}

export interface VendorDraft {
  subject: string;
  html: string;
  attachments: SavedVendorDraftAttachment[];
}

export interface SeedVendorDraftParams {
  subject?: string;
  html?: string;
  attachments?: VendorDraftAttachment[];
}

export interface VendorDraftStore {
  seed(draftId: string, params?: SeedVendorDraftParams): VendorDraft;
  find(draftId: string): VendorDraft | undefined;
  /** Numbered when taken. */
  freeId(baseId: string): string;
  delete(draftId: string): void;
  ids(): string[];
  clear(): void;
}

let attachmentCounter = 0;

export function saveVendorAttachment(
  attachment: VendorDraftAttachment,
): SavedVendorDraftAttachment {
  attachmentCounter += 1;
  return { ...attachment, id: `fake-draft-attachment-${attachmentCounter}` };
}

export function createVendorDraftStore(): VendorDraftStore {
  const drafts = new Map<string, VendorDraft>();

  return {
    seed(draftId, params = {}) {
      const draft = {
        subject: params.subject ?? 'Draft subject',
        html: params.html ?? '<p>Draft body</p>',
        attachments: (params.attachments ?? []).map(saveVendorAttachment),
      };
      drafts.set(draftId, draft);
      return draft;
    },
    find: (draftId) => drafts.get(draftId),
    freeId(baseId) {
      let id = baseId;
      for (let suffix = 2; drafts.has(id); suffix += 1) {
        id = `${baseId}-${suffix}`;
      }
      return id;
    },
    delete: (draftId) => {
      drafts.delete(draftId);
    },
    ids: () => [...drafts.keys()],
    clear: () => drafts.clear(),
  };
}
