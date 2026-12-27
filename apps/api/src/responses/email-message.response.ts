import type { EmailMessage, EmailMessageBody } from '@repo/database';
import type { MailAttachmentMeta } from '@repo/mail/provider';
import type { SentEmail, ThreadActionMessage } from '../services/email.service';
import { toEmailParticipantDto, type EmailParticipantDto } from './email-participant.response';

export interface EmailMessageDto {
  id: string;
  accountId: string;
  threadId: string;
  providerMessageId: string;
  from: EmailParticipantDto;
  to: EmailParticipantDto[];
  cc: EmailParticipantDto[] | null;
  subject: string | null;
  snippet: string | null;
  sentAt: Date;
  isUnread: boolean;
  isStarred: boolean;
  folder: EmailMessage['folder'];
  labelIds: string[];
  categoryId: string | null;
  needsReply: boolean;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
}

export interface StoredEmailBodyDto {
  messageId: string;
  textBody: string | null;
  htmlBody: string | null;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
}

export interface ThreadActionMessageDto extends EmailMessageDto {
  /** Only on a message whose provider call or flag update failed. */
  body?: StoredEmailBodyDto | null;
}

export interface EmailAttachmentDto {
  partId: string;
  attachmentId: string;
  filename: string;
  mimeType: string;
  size: number;
  contentId?: string;
  inline: boolean;
}

export interface EmailMessageResponse {
  message: EmailMessageDto;
}

export interface EmailThreadMessagesResponse {
  messages: ThreadActionMessageDto[];
}

export interface EmailAttachmentListResponse {
  attachments: EmailAttachmentDto[];
}

/** Sent without an envelope key. */
export interface SentEmailResponse {
  messageId: string;
  threadId: string;
}

function toEmailMessageDto(message: EmailMessage): EmailMessageDto {
  return {
    id: message.id,
    accountId: message.accountId,
    threadId: message.threadId,
    providerMessageId: message.providerMessageId,
    from: toEmailParticipantDto(message.from),
    to: message.to.map(toEmailParticipantDto),
    cc: message.cc?.map(toEmailParticipantDto) ?? null,
    subject: message.subject,
    snippet: message.snippet,
    sentAt: message.sentAt,
    isUnread: message.isUnread,
    isStarred: message.isStarred,
    folder: message.folder,
    labelIds: message.labelIds,
    categoryId: message.categoryId,
    needsReply: message.needsReply,
    createdAt: message.createdAt,
    updatedAt: message.updatedAt,
    deletedAt: message.deletedAt,
  };
}

function toStoredEmailBodyDto(body: EmailMessageBody | null): StoredEmailBodyDto | null {
  if (!body) return null;

  return {
    messageId: body.messageId,
    textBody: body.textBody,
    htmlBody: body.htmlBody,
    createdAt: body.createdAt,
    updatedAt: body.updatedAt,
    deletedAt: body.deletedAt,
  };
}

function toThreadActionMessageDto(message: ThreadActionMessage): ThreadActionMessageDto {
  const dto: ThreadActionMessageDto = toEmailMessageDto(message);
  if (message.body !== undefined) dto.body = toStoredEmailBodyDto(message.body);
  return dto;
}

function toEmailAttachmentDto(attachment: MailAttachmentMeta): EmailAttachmentDto {
  return {
    partId: attachment.partId,
    attachmentId: attachment.attachmentId,
    filename: attachment.filename,
    mimeType: attachment.mimeType,
    size: attachment.size,
    contentId: attachment.contentId,
    inline: attachment.inline,
  };
}

export function toEmailMessageResponse(message: EmailMessage): EmailMessageResponse {
  return { message: toEmailMessageDto(message) };
}

export function toEmailThreadMessagesResponse(
  messages: ThreadActionMessage[],
): EmailThreadMessagesResponse {
  return { messages: messages.map(toThreadActionMessageDto) };
}

export function toEmailAttachmentListResponse(
  attachments: MailAttachmentMeta[],
): EmailAttachmentListResponse {
  return { attachments: attachments.map(toEmailAttachmentDto) };
}

export function toSentEmailResponse(sentEmail: SentEmail): SentEmailResponse {
  return { messageId: sentEmail.messageId, threadId: sentEmail.threadId };
}
