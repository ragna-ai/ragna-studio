// Only providers know vendor wire formats. All ids are opaque.

export type MailProviderId = string;

export type MailFolder = 'inbox' | 'sent' | 'archive' | 'trash' | 'spam' | 'draft';

export interface MailAddress {
  name?: string;
  address: string;
}

export interface MailAttachmentMeta {
  /** Stable across flag changes, unlike attachmentId. */
  partId: string;
  /** Not stable: a draft's can differ on every read, and some are empty. */
  attachmentId: string;
  filename: string;
  mimeType: string;
  size: number;
  /** Set for `cid:` inline attachments. */
  contentId?: string;
  inline: boolean;
}

export interface MailAttachmentInput {
  filename: string;
  mimeType: string;
  content: Buffer;
  /** Embeds inline, referenced via `cid:`. */
  contentId?: string;
}

export interface MailBody {
  text: string | null;
  html: string | null;
  attachments: MailAttachmentMeta[];
}

export interface MailMessageMetadata {
  id: MailProviderId;
  threadId: MailProviderId;
  from: MailAddress | null;
  to: MailAddress[];
  cc: MailAddress[];
  bcc: MailAddress[];
  subject: string | null;
  snippet: string;
  date: Date;
  labelIds: MailProviderId[];
  folder: MailFolder;
  unread: boolean;
  starred: boolean;
}

export interface MailMessage extends MailMessageMetadata {
  body: MailBody;
  /** RFC 822 `Message-ID`, needed to thread a reply. */
  messageIdHeader: string | null;
  inReplyTo: string | null;
  /** Oldest first. */
  references: string[];
}

export interface MailThread {
  id: MailProviderId;
  messages: MailMessage[];
}

export interface MailAccountProfile {
  emailAddress: string;
  cursor: string;
}

export interface MailSyncMessageAdded {
  type: 'added';
  /** May name an already indexed message, so upsert. */
  message: MailMessageMetadata;
}

export interface MailSyncFlagsChanged {
  type: 'flagsChanged';
  messageId: MailProviderId;
  threadId: MailProviderId;
  labelIds: MailProviderId[];
  folder: MailFolder;
  unread: boolean;
  starred: boolean;
}

export interface MailSyncMessageDeleted {
  type: 'deleted';
  messageId: MailProviderId;
  threadId: MailProviderId;
}

export type MailSyncChange = MailSyncMessageAdded | MailSyncFlagsChanged | MailSyncMessageDeleted;

export interface MailSyncResult {
  status: 'ok';
  changes: MailSyncChange[];
  nextCursor: string;
}

/** E.g. an expired Gmail historyId: the caller does a full resync. */
export interface MailSyncCursorExpired {
  status: 'cursorExpired';
}

export type MailSyncOutcome = MailSyncResult | MailSyncCursorExpired;

export interface SendMailThreadingInput {
  threadId: MailProviderId;
  /** `Message-ID` of the message replied to. */
  inReplyToMessageId: string;
  /** Oldest first; `inReplyToMessageId` is appended automatically. */
  references?: string[];
  /** Gmail ignores this; Graph needs it for createReply. */
  replyToProviderMessageId: MailProviderId;
}

export interface SendMailInput {
  to: MailAddress[];
  cc?: MailAddress[];
  bcc?: MailAddress[];
  subject: string;
  text?: string;
  html?: string;
  attachments?: MailAttachmentInput[];
  /** Set to send a threaded reply. */
  thread?: SendMailThreadingInput;
}

export interface SendMailResult {
  messageId: MailProviderId;
  threadId: MailProviderId;
}

/** Persist only `id`; the contained message's id changes on every update. */
export interface MailDraftSummary {
  id: MailProviderId;
  threadId: MailProviderId;
  to: MailAddress[];
  cc: MailAddress[];
  bcc: MailAddress[];
  subject: string | null;
  snippet: string;
  date: Date;
}

export interface MailDraft extends MailDraftSummary {
  body: MailBody;
}

export interface UpdateMailDraftInput extends SendMailInput {
  /** Added next to what is already on the draft. */
  attachments?: MailAttachmentInput[];
  /** One that is already gone is skipped. */
  removeAttachments?: MailAttachmentMeta[];
}

export interface MailActionResult {
  messageId: MailProviderId;
  threadId: MailProviderId;
  labelIds: MailProviderId[];
  folder: MailFolder;
  unread: boolean;
  starred: boolean;
}

export interface MailLabel {
  id: MailProviderId;
  name: string;
  type: 'system' | 'user';
}

export interface MailSearchResult {
  threadIds: MailProviderId[];
  nextPageToken: string | null;
}

export interface MailAttachmentContent {
  size: number;
  data: Buffer;
}

/** Providers never refresh or cache tokens themselves. */
export interface MailProviderOptions {
  getAccessToken: () => Promise<string>;
  sleep?: (ms: number) => Promise<void>;
}

/** Implementations own tokens and vendor formats. */
export interface MailProvider {
  getProfile(): Promise<MailAccountProfile>;

  /** Returns `cursorExpired` instead of throwing. */
  syncFromCursor(cursor: string): Promise<MailSyncOutcome>;

  fetchThread(threadId: MailProviderId): Promise<MailThread>;

  /** Metadata only, no body. */
  fetchMessage(messageId: MailProviderId, format: 'metadata'): Promise<MailMessageMetadata>;
  fetchMessage(messageId: MailProviderId, format: 'full'): Promise<MailMessage>;

  send(input: SendMailInput): Promise<SendMailResult>;

  createDraft(input: SendMailInput): Promise<MailDraft>;

  /** No partial update, so re-supply `input.thread`. Attachments are kept except `removeAttachments`; all new ones are added or it throws. */
  updateDraft(draftId: MailProviderId, input: UpdateMailDraftInput): Promise<MailDraft>;

  getDraft(draftId: MailProviderId): Promise<MailDraft>;

  /** Paginates internally. */
  listDrafts(): Promise<MailDraftSummary[]>;

  /** The provider deletes the draft. */
  sendDraft(draftId: MailProviderId): Promise<SendMailResult>;

  deleteDraft(draftId: MailProviderId): Promise<void>;

  setArchived(messageId: MailProviderId, archived: boolean): Promise<MailActionResult>;
  setTrashed(messageId: MailProviderId, trashed: boolean): Promise<MailActionResult>;
  setStarred(messageId: MailProviderId, starred: boolean): Promise<MailActionResult>;
  setRead(messageId: MailProviderId, read: boolean): Promise<MailActionResult>;

  listLabels(): Promise<MailLabel[]>;

  /** Uses the provider's native query syntax. */
  search(query: string, pageToken?: string | null): Promise<MailSearchResult>;

  listRecentInboxThreadIds(limit: number): Promise<MailProviderId[]>;

  getAttachment(messageId: MailProviderId, attachmentId: string): Promise<MailAttachmentContent>;
}
