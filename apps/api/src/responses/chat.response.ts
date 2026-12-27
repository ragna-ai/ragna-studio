import type { Chat, ChatSearchMessageSnippet } from '@repo/database';
import type {
  ChatDetail,
  ChatList,
  ChatSearch,
  ChatSearchHit,
  ListedChat,
} from '../services/chat.service';
import { toAgentMarkDto, type AgentMarkDto, type AgentMarkSource } from './agent-mark.response';

export interface ChatAgentModelDto {
  id: string;
  provider: string;
  displayName: string;
}

export interface ChatAgentDto extends AgentMarkDto {
  id: string;
  name: string;
  aiModel: ChatAgentModelDto;
}

interface ChatAgentSource extends AgentMarkSource {
  id: string;
  name: string;
  aiModel: ChatAgentModelDto;
}

export interface ChatDto {
  id: string;
  userId: string;
  workspaceId: string;
  agentId: string;
  title: string;
  forkedFromChatId: string | null;
  forkedFromMessageId: string | null;
  createdAt: Date;
  updatedAt: Date;
  lastMessageAt: Date;
  deletedAt: Date | null;
}

export interface ChatForkSourceDto {
  chatId: string;
  title: string;
}

export interface ChatSummaryDto {
  id: string;
  title: string;
  createdAt: Date;
  updatedAt: Date;
  lastMessageAt: Date;
  agent: ChatAgentDto;
  /** Set when the chat was branched from another one. */
  forkedFrom: ChatForkSourceDto | null;
}

export interface ChatMessageDto {
  id: string;
  role: string;
  parts: unknown[];
  metadata?: Record<string, unknown>;
}

export interface ChatDetailDto {
  id: string;
  agent: ChatAgentDto;
  title: string;
  createdAt: Date;
  updatedAt: Date;
  messages: ChatMessageDto[] | null;
}

export interface ChatSearchResultDto {
  id: string;
  title: string;
  titleMatched: boolean;
  updatedAt: Date;
  agent: ChatAgentDto;
  messageSnippets: ChatSearchMessageSnippet[];
}

function toChatAgentDto(agent: ChatAgentSource): ChatAgentDto {
  const { icon, tone, imageUrl } = toAgentMarkDto(agent);

  return {
    id: agent.id,
    name: agent.name,
    icon,
    tone,
    imageUrl,
    aiModel: {
      id: agent.aiModel.id,
      provider: agent.aiModel.provider,
      displayName: agent.aiModel.displayName,
    },
  };
}

function toChatDto(chat: Chat): ChatDto {
  return {
    id: chat.id,
    userId: chat.userId,
    workspaceId: chat.workspaceId,
    agentId: chat.agentId,
    title: chat.title,
    forkedFromChatId: chat.forkedFromChatId,
    forkedFromMessageId: chat.forkedFromMessageId,
    createdAt: chat.createdAt,
    updatedAt: chat.updatedAt,
    lastMessageAt: chat.lastMessageAt,
    deletedAt: chat.deletedAt,
  };
}

function toChatSummaryDto(chat: ListedChat): ChatSummaryDto {
  return {
    id: chat.id,
    title: chat.title,
    createdAt: chat.createdAt,
    updatedAt: chat.updatedAt,
    lastMessageAt: chat.lastMessageAt,
    agent: toChatAgentDto(chat.agent),
    forkedFrom:
      chat.forkedFromChatId && chat.forkedFromChat
        ? { chatId: chat.forkedFromChatId, title: chat.forkedFromChat.title }
        : null,
  };
}

// Stored messages go out UIMessage-shaped, so the client can feed them into useChat as they are.
function toChatMessageDto(message: ChatDetail['messages'][number]): ChatMessageDto {
  return {
    id: message.id,
    role: message.role,
    parts: message.parts,
    metadata: message.metadata ?? undefined,
  };
}

function toChatSearchResultDto({ chat, messageSnippets }: ChatSearchHit): ChatSearchResultDto {
  return {
    id: chat.id,
    title: chat.title,
    titleMatched: chat.titleMatched,
    updatedAt: chat.updatedAt,
    agent: toChatAgentDto(chat.agent),
    messageSnippets: messageSnippets.map(({ messageId, snippet }) => ({ messageId, snippet })),
  };
}

export interface ChatResponse {
  chat: ChatDto;
}

export function toChatResponse(chat: Chat): ChatResponse {
  return { chat: toChatDto(chat) };
}

export interface ChatDetailResponse {
  chat: ChatDetailDto;
}

export function toChatDetailResponse(chat: ChatDetail): ChatDetailResponse {
  return {
    chat: {
      id: chat.id,
      agent: toChatAgentDto(chat.agent),
      title: chat.title,
      createdAt: chat.createdAt,
      updatedAt: chat.updatedAt,
      messages: chat.messages.length ? chat.messages.map(toChatMessageDto) : null,
    },
  };
}

export interface ChatListResponse {
  chats: ChatSummaryDto[];
  meta: { totalCount: number };
}

export function toChatListResponse({ chats, totalCount }: ChatList): ChatListResponse {
  return { chats: chats.map(toChatSummaryDto), meta: { totalCount } };
}

export interface ChatSearchResponse {
  results: ChatSearchResultDto[];
  totalCount: number;
}

export function toChatSearchResponse({ results, totalCount }: ChatSearch): ChatSearchResponse {
  return { results: results.map(toChatSearchResultDto), totalCount };
}
