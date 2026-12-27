import type { EmailDraft, EmailDraftAttachment } from '@repo/database';
import { toEmailParticipantDto, type EmailParticipantDto } from './email-participant.response';

export interface EmailDraftAttachmentDto {
  providerMessageId: string | null;
  providerAttachmentId: string;
  filename: string;
  mimeType: string;
  size: number;
  contentId: string | null;
  inline: boolean;
}

export interface EmailDraftDto {
  id: string;
  accountId: string;
  origin: EmailDraft['origin'];
  kind: EmailDraft['kind'];
  threadId: string | null;
  replyToMessageId: string | null;
  agentId: string | null;
  to: EmailParticipantDto[];
  cc: EmailParticipantDto[];
  bcc: EmailParticipantDto[];
  subject: string | null;
  content: string;
  text: string;
  quotedHtml: string | null;
  quotedText: string | null;
  attachments: EmailDraftAttachmentDto[];
  status: EmailDraft['status'];
  providerDraftId: string | null;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
}

export interface EmailDraftResponse {
  draft: EmailDraftDto;
}

export interface EmailDraftListResponse {
  drafts: EmailDraftDto[];
}

function toEmailDraftAttachmentDto(attachment: EmailDraftAttachment): EmailDraftAttachmentDto {
  return {
    providerMessageId: attachment.providerMessageId,
    providerAttachmentId: attachment.providerAttachmentId,
    filename: attachment.filename,
    mimeType: attachment.mimeType,
    size: attachment.size,
    contentId: attachment.contentId,
    inline: attachment.inline,
  };
}

function toEmailDraftDto(draft: EmailDraft): EmailDraftDto {
  return {
    id: draft.id,
    accountId: draft.accountId,
    origin: draft.origin,
    kind: draft.kind,
    threadId: draft.threadId,
    replyToMessageId: draft.replyToMessageId,
    agentId: draft.agentId,
    to: draft.to.map(toEmailParticipantDto),
    cc: draft.cc.map(toEmailParticipantDto),
    bcc: draft.bcc.map(toEmailParticipantDto),
    subject: draft.subject,
    content: draft.content,
    text: draft.text,
    quotedHtml: draft.quotedHtml,
    quotedText: draft.quotedText,
    attachments: draft.attachments.map(toEmailDraftAttachmentDto),
    status: draft.status,
    providerDraftId: draft.providerDraftId,
    createdAt: draft.createdAt,
    updatedAt: draft.updatedAt,
    deletedAt: draft.deletedAt,
  };
}

export function toEmailDraftResponse(draft: EmailDraft): EmailDraftResponse {
  return { draft: toEmailDraftDto(draft) };
}

export function toEmailDraftListResponse(drafts: EmailDraft[]): EmailDraftListResponse {
  return { drafts: drafts.map(toEmailDraftDto) };
}
