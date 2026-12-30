import type {
  BulkTrashThreadResult,
  EmailMessageDetail,
  EmailSearchPage,
  EmailThreadDetail,
  EmailThreadPage,
  EmailThreadSummary,
} from '../services/email.service';
import { toEmailParticipantDto } from './email-participant.response';
import type { EmailParticipantDto } from './email-participant.response';

export interface EmailThreadSummaryDto {
  id: string;
  subject: string | null;
  snippet: string | null;
  lastMessageAt: Date | null;
  participants: EmailParticipantDto[];
  labelIds: string[];
  categoryId: string | null;
  isUnread: boolean;
  isStarred: boolean;
  messageCount: number;
}

export interface EmailMessageBodyDto {
  text: string | null;
  html: string | null;
}

export interface EmailMessageDetailDto {
  id: string;
  from: EmailParticipantDto;
  to: EmailParticipantDto[];
  cc: EmailParticipantDto[];
  subject: string | null;
  snippet: string | null;
  sentAt: Date;
  isUnread: boolean;
  isStarred: boolean;
  labelIds: string[];
  categoryId: string | null;
  needsReply: boolean;
  body: EmailMessageBodyDto;
}

export interface BulkTrashThreadResultDto {
  threadId: string;
  ok: boolean;
}

/** Sent without an envelope key, like the detail and search bodies. */
export interface EmailThreadListResponse {
  threads: EmailThreadSummaryDto[];
  hasMore: boolean;
}

export interface EmailThreadDetailResponse {
  thread: EmailThreadSummaryDto;
  messages: EmailMessageDetailDto[];
}

export interface EmailSearchResponse {
  threads: EmailThreadSummaryDto[];
  nextPageToken: string | null;
}

export interface BulkTrashThreadsResponse {
  results: BulkTrashThreadResultDto[];
}

function toEmailThreadSummaryDto(thread: EmailThreadSummary): EmailThreadSummaryDto {
  return {
    id: thread.id,
    subject: thread.subject,
    snippet: thread.snippet,
    lastMessageAt: thread.lastMessageAt,
    participants: thread.participants.map(toEmailParticipantDto),
    labelIds: thread.labelIds,
    categoryId: thread.categoryId,
    isUnread: thread.isUnread,
    isStarred: thread.isStarred,
    messageCount: thread.messageCount,
  };
}

function toEmailMessageDetailDto(message: EmailMessageDetail): EmailMessageDetailDto {
  return {
    id: message.id,
    from: toEmailParticipantDto(message.from),
    to: message.to.map(toEmailParticipantDto),
    cc: message.cc.map(toEmailParticipantDto),
    subject: message.subject,
    snippet: message.snippet,
    sentAt: message.sentAt,
    isUnread: message.isUnread,
    isStarred: message.isStarred,
    labelIds: message.labelIds,
    categoryId: message.categoryId,
    needsReply: message.needsReply,
    body: { text: message.body.text, html: message.body.html },
  };
}

function toBulkTrashThreadResultDto(result: BulkTrashThreadResult): BulkTrashThreadResultDto {
  return { threadId: result.threadId, ok: result.ok };
}

export function toEmailThreadListResponse({
  threads,
  hasMore,
}: EmailThreadPage): EmailThreadListResponse {
  return { threads: threads.map(toEmailThreadSummaryDto), hasMore };
}

export function toEmailThreadDetailResponse({
  thread,
  messages,
}: EmailThreadDetail): EmailThreadDetailResponse {
  return {
    thread: toEmailThreadSummaryDto(thread),
    messages: messages.map(toEmailMessageDetailDto),
  };
}

export function toEmailSearchResponse({
  threads,
  nextPageToken,
}: EmailSearchPage): EmailSearchResponse {
  return { threads: threads.map(toEmailThreadSummaryDto), nextPageToken };
}

export function toBulkTrashThreadsResponse(
  results: BulkTrashThreadResult[],
): BulkTrashThreadsResponse {
  return { results: results.map(toBulkTrashThreadResultDto) };
}
