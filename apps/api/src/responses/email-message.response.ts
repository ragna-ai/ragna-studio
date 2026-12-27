import type { EmailMessage } from '@repo/database';
import type { MailAttachmentMeta } from '@repo/mail/provider';
import type { SentEmail } from '../services/email.service';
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
  messages: EmailMessageDto[];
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
  messages: EmailMessage[],
): EmailThreadMessagesResponse {
  return { messages: messages.map(toEmailMessageDto) };
}

export function toEmailAttachmentListResponse(
  attachments: MailAttachmentMeta[],
): EmailAttachmentListResponse {
  return { attachments: attachments.map(toEmailAttachmentDto) };
}

export function toSentEmailResponse(sentEmail: SentEmail): SentEmailResponse {
  return { messageId: sentEmail.messageId, threadId: sentEmail.threadId };
}
