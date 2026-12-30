// packages/mail/src/provider/gmail/gmail.provider.ts
//
// `MailProvider` implementation backed by the Gmail REST API v1. Owns every
// Gmail-specific detail (label ids, history records, MIME part trees); the
// rest of the app only ever sees `../mail-provider` types.
//
// https://developers.google.com/gmail/api/reference/rest

import MailComposer from 'nodemailer/lib/mail-composer';
import type {
  MailAccountProfile,
  MailActionResult,
  MailAddress,
  MailAttachmentContent,
  MailAttachmentInput,
  MailAttachmentMeta,
  MailDraft,
  MailDraftSummary,
  MailLabel,
  MailMessage,
  MailMessageMetadata,
  MailProvider,
  MailProviderId,
  MailProviderOptions,
  MailSearchResult,
  MailSyncChange,
  MailSyncOutcome,
  MailThread,
  SendMailInput,
  SendMailResult,
  UpdateMailDraftInput,
} from '../mail-provider';
import { excludeDraftAttachments } from '../draft-attachments';
import type { VendorClient, VendorRequestOptions } from '@repo/integrations/http';
import { isMailNotFoundError } from '../errors';
import { createGmailClient, gmailResponseError } from './gmail.client';
import {
  hasChatLabel,
  listDraftAttachmentParts,
  toAttachmentMeta,
  toMailDraft,
  toMailDraftSummary,
  toMailFolder,
  toMailMessage,
  toMailMessageMetadata,
} from './gmail.parse';
import { aggregateHistoryPage } from './gmail.sync';
import type { GmailAggregatedChange } from './gmail.sync';
import type {
  GmailAttachmentResource,
  GmailDraftResource,
  GmailDraftsListResponse,
  GmailHistoryListResponse,
  GmailLabelsListResponse,
  GmailMessagePart,
  GmailMessageResource,
  GmailMessageSendResponse,
  GmailProfileResource,
  GmailThreadResource,
  GmailThreadsListResponse,
} from './gmail.types';

const LABEL_UNREAD = 'UNREAD';
const LABEL_STARRED = 'STARRED';
const LABEL_INBOX = 'INBOX';

// history.list restricted to the record types syncFromCursor cares about;
// omits `labelAdded`/`labelRemoved` events for labels we don't surface.
const HISTORY_TYPES = ['messageAdded', 'labelAdded', 'labelRemoved', 'messageDeleted'];

const SEARCH_PAGE_SIZE = '50';
const DRAFTS_PAGE_SIZE = '50';

/** An attachment of the message to build: a new one, or one kept from the draft. */
interface OutgoingGmailAttachment extends MailAttachmentInput {
  /** Set to keep a kept attachment's disposition; new ones leave it to their contentId. */
  disposition?: 'inline' | 'attachment';
}

interface DraftAttachmentPart extends MailAttachmentMeta {
  part: GmailMessagePart;
}

/** Body shape Gmail expects for both `messages.send` and `drafts.{create,update}`. */
interface GmailRawMessageBody {
  raw: string;
  threadId?: string;
}

export class GmailProvider implements MailProvider {
  private readonly client: VendorClient;
  private cachedEmailAddress: string | undefined;

  constructor(options: MailProviderOptions) {
    this.client = createGmailClient(options);
  }

  async getProfile(): Promise<MailAccountProfile> {
    const profile = await this.request<GmailProfileResource>('users/me/profile');
    return { emailAddress: profile.emailAddress, cursor: profile.historyId };
  }

  async syncFromCursor(cursor: string): Promise<MailSyncOutcome> {
    const aggregated = new Map<string, GmailAggregatedChange>();
    let nextCursor = cursor;
    let pageToken: string | undefined;

    do {
      const page = await this.fetchHistoryPage(cursor, pageToken);

      if (page === null) {
        return { status: 'cursorExpired' };
      }

      aggregateHistoryPage(page, aggregated);
      if (page.historyId) {
        nextCursor = page.historyId;
      }
      pageToken = page.nextPageToken;
    } while (pageToken);

    const changes = await this.resolveChanges(aggregated);
    return { status: 'ok', changes, nextCursor };
  }

  async fetchThread(threadId: MailProviderId): Promise<MailThread> {
    const raw = await this.request<GmailThreadResource>(`users/me/threads/${threadId}?format=full`);
    const messages = raw.messages.filter((message) => !hasChatLabel(message.labelIds ?? []));
    return { id: raw.id, messages: messages.map(toMailMessage) };
  }

  fetchMessage(messageId: MailProviderId, format: 'metadata'): Promise<MailMessageMetadata>;
  fetchMessage(messageId: MailProviderId, format: 'full'): Promise<MailMessage>;
  async fetchMessage(
    messageId: MailProviderId,
    format: 'metadata' | 'full',
  ): Promise<MailMessageMetadata | MailMessage> {
    const raw = await this.request<GmailMessageResource>(
      `users/me/messages/${messageId}?format=${format}`,
    );
    return format === 'full' ? toMailMessage(raw) : toMailMessageMetadata(raw);
  }

  async send(input: SendMailInput): Promise<SendMailResult> {
    const raw = await this.buildOutgoingRaw(input);

    const sent = await this.request<GmailMessageSendResponse>('users/me/messages/send', {
      method: 'POST',
      body: JSON.stringify(this.buildRawMessageBody(raw, input)),
    });

    return { messageId: sent.id, threadId: sent.threadId };
  }

  async createDraft(input: SendMailInput): Promise<MailDraft> {
    const raw = await this.buildOutgoingRaw(input);

    const created = await this.request<GmailDraftResource>('users/me/drafts', {
      method: 'POST',
      body: JSON.stringify({ message: this.buildRawMessageBody(raw, input) }),
    });

    // The create response's nested message carries only id/threadId, not the
    // parsed body Gmail derived from `raw`; re-fetch to return the same
    // authoritative shape `getDraft` does.
    return this.getDraft(created.id);
  }

  /** Gmail can only replace a draft as a whole, so every kept attachment is read before the write. */
  async updateDraft(draftId: MailProviderId, input: UpdateMailDraftInput): Promise<MailDraft> {
    const kept = await this.loadKeptAttachments(draftId, input.removeAttachments ?? []);
    const raw = await this.buildOutgoingRaw({
      ...input,
      attachments: kept.concat(input.attachments ?? []),
    });

    await this.request<GmailDraftResource>(`users/me/drafts/${draftId}`, {
      method: 'PUT',
      body: JSON.stringify({ message: this.buildRawMessageBody(raw, input) }),
    });

    return this.getDraft(draftId);
  }

  /**
   * Throws a not-found vendor error if the draft no longer exists (already
   * sent or discarded elsewhere); callers tell it apart with `isMailNotFoundError`.
   */
  async getDraft(draftId: MailProviderId): Promise<MailDraft> {
    const raw = await this.request<GmailDraftResource>(`users/me/drafts/${draftId}?format=full`);
    return toMailDraft(raw);
  }

  async listDrafts(): Promise<MailDraftSummary[]> {
    const summaries: MailDraftSummary[] = [];
    let pageToken: string | undefined;

    do {
      const params = new URLSearchParams({ maxResults: DRAFTS_PAGE_SIZE });
      if (pageToken) {
        params.set('pageToken', pageToken);
      }

      const page = await this.request<GmailDraftsListResponse>(
        `users/me/drafts?${params.toString()}`,
      );
      for (const stub of page.drafts ?? []) {
        summaries.push(await this.getDraftSummary(stub.id));
      }
      pageToken = page.nextPageToken;
    } while (pageToken);

    return summaries;
  }

  async sendDraft(draftId: MailProviderId): Promise<SendMailResult> {
    const sent = await this.request<GmailMessageSendResponse>('users/me/drafts/send', {
      method: 'POST',
      body: JSON.stringify({ id: draftId }),
    });

    return { messageId: sent.id, threadId: sent.threadId };
  }

  /**
   * Same 404-on-already-gone semantics as `getDraft`; deleting a draft that
   * was already discarded (or just sent, which deletes it server-side) is
   * surfaced as a not-found vendor error, not a generic failure.
   */
  async deleteDraft(draftId: MailProviderId): Promise<void> {
    await this.requestVoid(`users/me/drafts/${draftId}`, { method: 'DELETE' });
  }

  async setArchived(messageId: MailProviderId, archived: boolean): Promise<MailActionResult> {
    return archived
      ? this.modifyMessage(messageId, [], [LABEL_INBOX])
      : this.modifyMessage(messageId, [LABEL_INBOX], []);
  }

  async setTrashed(messageId: MailProviderId, trashed: boolean): Promise<MailActionResult> {
    if (trashed) {
      const result = await this.request<GmailMessageResource>(
        `users/me/messages/${messageId}/trash`,
        { method: 'POST', idempotent: true },
      );
      return toMailActionResult(result);
    }

    // Gmail's `untrash` endpoint only removes the TRASH label, it doesn't
    // restore INBOX membership - a follow-up `modify` call adds it back, and
    // its response is the authoritative final label state.
    await this.request<GmailMessageResource>(`users/me/messages/${messageId}/untrash`, {
      method: 'POST',
      idempotent: true,
    });
    return this.modifyMessage(messageId, [LABEL_INBOX], []);
  }

  async setStarred(messageId: MailProviderId, starred: boolean): Promise<MailActionResult> {
    return starred
      ? this.modifyMessage(messageId, [LABEL_STARRED], [])
      : this.modifyMessage(messageId, [], [LABEL_STARRED]);
  }

  async setRead(messageId: MailProviderId, read: boolean): Promise<MailActionResult> {
    return read
      ? this.modifyMessage(messageId, [], [LABEL_UNREAD])
      : this.modifyMessage(messageId, [LABEL_UNREAD], []);
  }

  async listLabels(): Promise<MailLabel[]> {
    const response = await this.request<GmailLabelsListResponse>('users/me/labels');
    return (response.labels ?? []).map((label) => ({
      id: label.id,
      name: label.name,
      type: label.type === 'system' ? 'system' : 'user',
    }));
  }

  async search(query: string, pageToken?: string | null): Promise<MailSearchResult> {
    const params = new URLSearchParams({ q: query, maxResults: SEARCH_PAGE_SIZE });
    if (pageToken) {
      params.set('pageToken', pageToken);
    }

    const response = await this.request<GmailThreadsListResponse>(
      `users/me/threads?${params.toString()}`,
    );
    return {
      threadIds: (response.threads ?? []).map((thread) => thread.id),
      nextPageToken: response.nextPageToken ?? null,
    };
  }

  async listRecentInboxThreadIds(limit: number): Promise<MailProviderId[]> {
    const threadIds: MailProviderId[] = [];
    let pageToken: string | null | undefined;

    do {
      const page = await this.search('in:inbox', pageToken);
      threadIds.push(...page.threadIds);
      pageToken = page.nextPageToken;
    } while (pageToken && threadIds.length < limit);

    return threadIds.slice(0, limit);
  }

  async getAttachment(
    messageId: MailProviderId,
    attachmentId: string,
  ): Promise<MailAttachmentContent> {
    const response = await this.request<GmailAttachmentResource>(
      `users/me/messages/${messageId}/attachments/${attachmentId}`,
    );
    return { size: response.size, data: Buffer.from(response.data, 'base64url') };
  }

  // --- internals ---------------------------------------------------------

  private request<T>(path: string, options?: VendorRequestOptions): Promise<T> {
    return this.client.request<T>(path, options);
  }

  private requestVoid(path: string, options?: VendorRequestOptions): Promise<void> {
    return this.client.requestVoid(path, options);
  }

  /** `drafts.list` only returns draft/message ids; fetch metadata for the folder listing. */
  private async getDraftSummary(draftId: MailProviderId): Promise<MailDraftSummary> {
    const raw = await this.request<GmailDraftResource>(
      `users/me/drafts/${draftId}?format=metadata`,
    );
    return toMailDraftSummary(raw);
  }

  private async loadKeptAttachments(
    draftId: MailProviderId,
    removed: readonly MailAttachmentMeta[],
  ): Promise<OutgoingGmailAttachment[]> {
    const draft = await this.request<GmailDraftResource>(`users/me/drafts/${draftId}?format=full`);
    const { id: messageId, payload } = draft.message;
    const parts: DraftAttachmentPart[] = payload
      ? listDraftAttachmentParts(payload).map((part) => ({ ...toAttachmentMeta(part), part }))
      : [];

    const kept: OutgoingGmailAttachment[] = [];
    for (const attachment of excludeDraftAttachments(parts, removed)) {
      const content = await this.loadPartContent(messageId, attachment.part);
      kept.push({
        filename: attachment.filename,
        mimeType: attachment.mimeType,
        content,
        contentId: attachment.contentId,
        disposition: attachment.inline ? 'inline' : 'attachment',
      });
    }
    return kept;
  }

  private async loadPartContent(
    messageId: MailProviderId,
    part: GmailMessagePart,
  ): Promise<Buffer> {
    const { data, attachmentId, size } = part.body ?? {};
    if (data !== undefined) return Buffer.from(data, 'base64url');
    if (attachmentId) {
      const content = await this.getAttachment(messageId, attachmentId);
      return content.data;
    }
    if (size === 0 && !part.parts) return Buffer.alloc(0);
    throw gmailResponseError(`draft part ${part.partId} has no content to read`);
  }

  private async fetchHistoryPage(
    startHistoryId: string,
    pageToken: string | undefined,
  ): Promise<GmailHistoryListResponse | null> {
    const params = new URLSearchParams({ startHistoryId });
    for (const type of HISTORY_TYPES) {
      params.append('historyTypes', type);
    }
    if (pageToken) {
      params.set('pageToken', pageToken);
    }

    try {
      return await this.request<GmailHistoryListResponse>(`users/me/history?${params.toString()}`);
    } catch (error) {
      // A 404 here means Gmail can no longer resolve startHistoryId (it
      // expires on long-idle accounts): the caller needs a full resync.
      if (isMailNotFoundError(error)) {
        return null;
      }
      throw error;
    }
  }

  private async resolveChanges(
    aggregated: Map<string, GmailAggregatedChange>,
  ): Promise<MailSyncChange[]> {
    const changes: MailSyncChange[] = [];

    for (const change of aggregated.values()) {
      if (change.type === 'deleted') {
        changes.push({ type: 'deleted', messageId: change.messageId, threadId: change.threadId });
        continue;
      }

      if (change.type === 'added') {
        // The message can be gone by the time we fetch it (e.g. spam
        // auto-purge, immediate user delete): messagesAdded already fired,
        // but messages.get 404s. Drop it rather than let it bubble up and
        // fail the whole sync - there's nothing to import, and there's no
        // local row for a later `deleted` history record to clean up either.
        let message: MailMessageMetadata;
        try {
          message = await this.fetchMessage(change.messageId, 'metadata');
        } catch (error) {
          if (isMailNotFoundError(error)) {
            continue;
          }
          throw error;
        }
        if (hasChatLabel(message.labelIds)) {
          continue;
        }
        changes.push({ type: 'added', message });
        continue;
      }

      changes.push({
        type: 'flagsChanged',
        messageId: change.messageId,
        threadId: change.threadId,
        labelIds: change.labelIds,
        folder: toMailFolder(change.labelIds),
        unread: change.labelIds.includes(LABEL_UNREAD),
        starred: change.labelIds.includes(LABEL_STARRED),
      });
    }

    return changes;
  }

  private async modifyMessage(
    messageId: MailProviderId,
    addLabelIds: string[],
    removeLabelIds: string[],
  ): Promise<MailActionResult> {
    const updated = await this.request<GmailMessageResource>(
      `users/me/messages/${messageId}/modify`,
      {
        method: 'POST',
        idempotent: true,
        body: JSON.stringify({ addLabelIds, removeLabelIds }),
      },
    );
    return toMailActionResult(updated);
  }

  private async getOwnEmailAddress(): Promise<string> {
    if (!this.cachedEmailAddress) {
      this.cachedEmailAddress = (await this.getProfile()).emailAddress;
    }
    return this.cachedEmailAddress;
  }

  private async buildOutgoingRaw(
    input: Omit<SendMailInput, 'attachments'> & { attachments?: OutgoingGmailAttachment[] },
  ): Promise<string> {
    const from = await this.getOwnEmailAddress();

    const mailOptions: ConstructorParameters<typeof MailComposer>[0] = {
      from,
      to: input.to.map(toNodemailerAddress),
      cc: input.cc?.map(toNodemailerAddress),
      bcc: input.bcc?.map(toNodemailerAddress),
      subject: input.subject,
      text: input.text,
      html: input.html,
      attachments: input.attachments?.map((attachment) => ({
        filename: attachment.filename,
        content: attachment.content,
        contentType: attachment.mimeType,
        cid: attachment.contentId,
        contentDisposition: attachment.disposition,
      })),
    };

    if (input.thread) {
      mailOptions.inReplyTo = input.thread.inReplyToMessageId;
      mailOptions.references = [
        ...(input.thread.references ?? []),
        input.thread.inReplyToMessageId,
      ];
    }

    const message = new MailComposer(mailOptions).compile();
    // Gmail reads the recipients from the headers only, and nodemailer drops Bcc by default.
    message.keepBcc = true;
    const buffer = await message.build();
    return buffer.toString('base64url');
  }

  /** Wraps a MIME `raw` blob with `threadId` when `input` threads it, for send and draft writes alike. */
  private buildRawMessageBody(raw: string, input: SendMailInput): GmailRawMessageBody {
    const body: GmailRawMessageBody = { raw };
    if (input.thread) {
      body.threadId = input.thread.threadId;
    }
    return body;
  }
}

function toMailActionResult(raw: GmailMessageResource): MailActionResult {
  const labelIds = raw.labelIds ?? [];
  return {
    messageId: raw.id,
    threadId: raw.threadId,
    labelIds,
    folder: toMailFolder(labelIds),
    unread: labelIds.includes(LABEL_UNREAD),
    starred: labelIds.includes(LABEL_STARRED),
  };
}

function toNodemailerAddress(address: MailAddress): { name?: string; address: string } {
  return { name: address.name, address: address.address };
}

export function createGmailProvider(options: MailProviderOptions): GmailProvider {
  return new GmailProvider(options);
}
