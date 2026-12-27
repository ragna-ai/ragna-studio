import type { EmailAutoDraftSender } from '@repo/database';

export interface EmailAutoDraftSenderDto {
  id: string;
  accountId: string;
  senderEmail: string;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
}

export interface EmailAutoDraftSenderResponse {
  sender: EmailAutoDraftSenderDto;
}

export interface EmailAutoDraftSenderListResponse {
  senders: EmailAutoDraftSenderDto[];
}

function toEmailAutoDraftSenderDto(sender: EmailAutoDraftSender): EmailAutoDraftSenderDto {
  return {
    id: sender.id,
    accountId: sender.accountId,
    senderEmail: sender.senderEmail,
    createdAt: sender.createdAt,
    updatedAt: sender.updatedAt,
    deletedAt: sender.deletedAt,
  };
}

export function toEmailAutoDraftSenderResponse(
  sender: EmailAutoDraftSender,
): EmailAutoDraftSenderResponse {
  return { sender: toEmailAutoDraftSenderDto(sender) };
}

export function toEmailAutoDraftSenderListResponse(
  senders: EmailAutoDraftSender[],
): EmailAutoDraftSenderListResponse {
  return { senders: senders.map(toEmailAutoDraftSenderDto) };
}
