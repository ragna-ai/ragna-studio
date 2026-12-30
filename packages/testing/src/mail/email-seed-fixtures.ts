import type {
  EmailDraft,
  EmailDraftAttachment,
  EmailDraftKind,
  EmailDraftOrigin,
  EmailDraftStatus,
  EmailMessageFolder,
  EmailParticipant,
  EmailThread,
} from '@repo/database';
import {
  createEmailDraft,
  upsertEmailMessageBody,
  upsertEmailMessageByProviderMessageId,
  upsertEmailThreadByProviderThreadId,
} from '@repo/database';

export interface SeedThreadWithMessageParams {
  accountId: string;
  providerThreadId?: string;
  providerMessageId?: string;
  subject?: string;
  snippet?: string;
  from?: EmailParticipant;
  to?: EmailParticipant[];
  labelIds?: string[];
  folder?: EmailMessageFolder;
  isUnread?: boolean;
  isStarred?: boolean;
  categoryId?: string;
  sentAt?: Date;
  /** False leaves the body unpersisted. */
  withBody?: boolean;
  textBody?: string;
  htmlBody?: string;
}

export interface SeededThreadWithMessage {
  thread: EmailThread;
  messageId: string;
  providerMessageId: string;
  providerThreadId: string;
}

/** `withBody: false` models a message whose body wasn't fetched yet. */
export async function seedEmailThreadWithMessage(
  params: SeedThreadWithMessageParams,
): Promise<SeededThreadWithMessage> {
  const providerThreadId = params.providerThreadId ?? `provider-thread-${crypto.randomUUID()}`;
  const providerMessageId = params.providerMessageId ?? `provider-message-${crypto.randomUUID()}`;
  const sentAt = params.sentAt ?? new Date();
  const from = params.from ?? { name: 'Sender', email: 'sender@example.test' };
  const to = params.to ?? [{ name: 'Recipient', email: 'recipient@example.test' }];

  const thread = await upsertEmailThreadByProviderThreadId({
    accountId: params.accountId,
    providerThreadId,
    subject: params.subject ?? 'Test subject',
    snippet: params.snippet ?? 'Test snippet',
    lastMessageAt: sentAt,
    participants: [from, ...to],
  });

  const message = await upsertEmailMessageByProviderMessageId({
    accountId: params.accountId,
    threadId: thread.id,
    providerMessageId,
    from,
    to,
    cc: [],
    subject: params.subject ?? 'Test subject',
    snippet: params.snippet ?? 'Test snippet',
    sentAt,
    isUnread: params.isUnread ?? true,
    isStarred: params.isStarred ?? false,
    folder: params.folder ?? 'inbox',
    labelIds: params.labelIds ?? ['INBOX'],
    categoryId: params.categoryId ?? null,
  });

  if (params.withBody ?? true) {
    await upsertEmailMessageBody({
      messageId: message.id,
      textBody: params.textBody ?? 'Hello, this is a seeded message body.',
      htmlBody: params.htmlBody ?? '<p>Hello, this is a seeded message body.</p>',
    });
  }

  return { thread, messageId: message.id, providerMessageId, providerThreadId };
}

/** Defaults to an AI reply draft. */
export function seedEmailDraft(params: {
  accountId: string;
  threadId?: string | null;
  agentId?: string | null;
  origin?: EmailDraftOrigin;
  kind?: EmailDraftKind;
  replyToMessageId?: string;
  to?: EmailParticipant[];
  subject?: string | null;
  content?: string;
  text?: string;
  /** Read-only quoted history. */
  quotedHtml?: string | null;
  quotedText?: string | null;
  attachments?: EmailDraftAttachment[];
  status?: EmailDraftStatus;
  providerDraftId?: string;
}): Promise<EmailDraft> {
  return createEmailDraft({
    accountId: params.accountId,
    origin: params.origin ?? 'ai',
    kind: params.kind ?? 'reply',
    threadId: params.threadId ?? null,
    agentId: params.agentId ?? null,
    replyToMessageId: params.replyToMessageId ?? null,
    to: params.to ?? [],
    subject: params.subject ?? null,
    content: params.content ?? '<p>Draft reply content.</p>',
    text: params.text ?? 'Draft reply content.',
    quotedHtml: params.quotedHtml ?? null,
    quotedText: params.quotedText ?? null,
    attachments: params.attachments ?? [],
    status: params.status ?? 'ready',
    providerDraftId: params.providerDraftId ?? null,
  });
}
