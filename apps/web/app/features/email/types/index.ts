// Dates cross the wire as ISO strings, never `Date`.

import type { IntegrationIdIn } from '@repo/integrations/catalog';

export type EmailAccountSyncState =
  | 'idle'
  | 'syncing'
  | 'error'
  | 'reauth_required';

export type EmailFolder = 'inbox' | 'archived' | 'trashed' | 'starred' | 'sent';

export type EmailIntegrationId = IntegrationIdIn<'mail'>;

export type EmailDraftStatus = 'generating' | 'ready' | 'discarded' | 'sent';
export type EmailDraftOrigin = 'ai' | 'user';
export type EmailDraftKind = 'new' | 'reply' | 'forward';

export interface EmailParticipant {
  name: string | null;
  email: string;
}

export interface EmailAccount {
  id: string;
  email: string;
  integrationId: EmailIntegrationId;
  defaultAgentId: string | null;
  syncState: EmailAccountSyncState;
  lastSyncedAt: string | null;
}

export interface EmailAccountStatusResponse {
  connected: boolean;
  account: EmailAccount | null;
}

export interface UpdateEmailAccountSettingsRequest {
  defaultAgentId?: string | null;
}

export interface EmailCategory {
  id: string;
  accountId: string;
  name: string;
  description: string;
  color: string;
  autoDraft: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface EmailCategoryListResponse {
  categories: EmailCategory[];
}

export interface EmailCategoryResponse {
  category: EmailCategory;
}

export interface CreateEmailCategoryRequest {
  name: string;
  description?: string;
  color: string;
  autoDraft?: boolean;
}

export type UpdateEmailCategoryRequest = Partial<CreateEmailCategoryRequest>;

export interface EmailAutoDraftSender {
  id: string;
  accountId: string;
  senderEmail: string;
  createdAt: string;
  updatedAt: string;
}

export interface EmailAutoDraftSenderListResponse {
  senders: EmailAutoDraftSender[];
}

export interface EmailAutoDraftSenderResponse {
  sender: EmailAutoDraftSender;
}

export interface EmailThreadSummary {
  id: string;
  subject: string | null;
  snippet: string | null;
  lastMessageAt: string | null;
  participants: EmailParticipant[];
  labelIds: string[];
  categoryId: string | null;
  isUnread: boolean;
  /** Any message in the thread is starred. */
  isStarred: boolean;
  messageCount: number;
}

export interface EmailThreadListResponse {
  threads: EmailThreadSummary[];
  hasMore: boolean;
}

export interface EmailThreadListFilters {
  categoryId: string | null;
  labelId: string | null;
  folder: EmailFolder | null;
  unreadOnly: boolean;
  starredOnly: boolean;
  dateFrom: string | null;
  dateTo: string | null;
}

export interface EmailMessageDetail {
  id: string;
  from: EmailParticipant;
  to: EmailParticipant[];
  cc: EmailParticipant[];
  subject: string | null;
  snippet: string | null;
  sentAt: string;
  isUnread: boolean;
  isStarred: boolean;
  labelIds: string[];
  categoryId: string | null;
  needsReply: boolean;
  body: { text: string | null; html: string | null };
}

export interface EmailThreadDetailResponse {
  thread: EmailThreadSummary;
  messages: EmailMessageDetail[];
}

/** Raw row without `body` (a separate table). Don't add it, or merges drop the cached `body`. */
export type EmailMessageActionRow = Omit<EmailMessageDetail, 'body'>;

export interface EmailMessageActionResponse {
  message: EmailMessageActionRow;
}

export interface EmailThreadActionResponse {
  messages: EmailMessageActionRow[];
}

/** The API caps a batch at 50 ids. */
export interface EmailBulkTrashRequest {
  threadIds: string[];
}

/** One failed thread doesn't fail the batch. */
export interface EmailBulkTrashResult {
  threadId: string;
  ok: boolean;
}

export interface EmailBulkTrashResponse {
  results: EmailBulkTrashResult[];
}

export interface EmailSearchResponse {
  threads: EmailThreadSummary[];
  nextPageToken: string | null;
}

export interface SendEmailResponse {
  messageId: string;
  threadId: string;
}

export interface SendEmailDraftVariables {
  draftId: string;
  to: string[];
  cc?: string[];
  bcc?: string[];
  subject: string;
  html: string;
  text: string;
  content?: string;
  mediaIds?: string[];
  files?: File[];
}

export interface MediaListItem {
  id: string;
  filename: string;
  mimeType: string;
  size: number;
  createdAt: string;
}

export interface MediaListResponse {
  media: MediaListItem[];
}

// The draft DTO is the `email_drafts` row as-is, dates as ISO strings.

export interface EmailDraftAttachment {
  id: string;
  filename: string;
  mimeType: string;
  size: number;
  contentId: string | null;
  inline: boolean;
}

export interface EmailDraft {
  id: string;
  accountId: string;
  origin: EmailDraftOrigin;
  kind: EmailDraftKind;
  threadId: string | null;
  replyToMessageId: string | null;
  agentId: string | null;
  to: EmailParticipant[];
  cc: EmailParticipant[];
  bcc: EmailParticipant[];
  subject: string | null;
  /** HTML. */
  content: string;
  /** Plain-text MIME sibling of `content`, always written alongside it. */
  text: string;
  /** Never client-writable. Null for kind 'new' and for older drafts. */
  quotedHtml: string | null;
  quotedText: string | null;
  attachments: EmailDraftAttachment[];
  status: EmailDraftStatus;
  providerDraftId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface EmailDraftListResponse {
  drafts: EmailDraft[];
}

export interface EmailDraftResponse {
  draft: EmailDraft;
}

/** `content` and `text` are always sent together. */
export interface EmailDraftEditableFields {
  to: EmailParticipant[];
  cc: EmailParticipant[];
  bcc: EmailParticipant[];
  subject: string;
  content: string;
  text: string;
  /** All draft attachments removed since the composer opened. */
  removedAttachmentIds: string[];
}

export interface CreateEmailDraftRequest {
  kind: EmailDraftKind;
  threadId?: string;
  replyToMessageId?: string;
  /** Only for a `reply`: addresses everyone on the message except the user. */
  replyAll?: boolean;
}

/** Creation-only fields are rejected by PATCH, hence not a `Partial<EmailDraft>`. */
export type UpdateEmailDraftRequest = Partial<EmailDraftEditableFields> & {
  /** Forces the provider write-back. Not persisted. */
  flush?: boolean;
};

export interface TriggerEmailDraftRequest {
  threadId: string;
  replyToMessageId: string;
  agentId?: string;
}
