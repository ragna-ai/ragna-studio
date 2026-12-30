import type { Agent, AgentSettings, StoredAgentToolGrant } from '@repo/database';
import type { AiModel } from '@repo/database/schema';
import type { AgentLockActions } from '../services/agent-lock.service';
import type { UploadedAgentImage } from '../services/agent-image.service';
import type { AgentDetail, AgentList, ListedAgent, SavedAgent } from '../services/agent.service';
import { toAgentLockDto } from './agent-lock.response';
import type { AgentLockDto } from './agent-lock.response';
import { toAgentMarkDto } from './agent-mark.response';

export interface AgentDto {
  id: string;
  userId: string | null;
  workspaceId: string;
  aiModelId: string;
  name: string;
  description: string | null;
  systemPrompt: string;
  context: string | null;
  toolGrants: StoredAgentToolGrant[];
  defaultDatasetId: string | null;
  icon: string | null;
  tone: string | null;
  imageMediaId: string | null;
  imageUrl: string | null;
  settings: AgentSettings;
  createdAt: Date;
  updatedAt: Date;
}

export interface AgentModelDto {
  provider: string;
  model: string;
  displayName: string;
}

export interface AgentDetailDto extends AgentDto {
  aiModel: AgentModelDto;
  lock: AgentLockDto | null;
  lockActions: AgentLockActions;
}

export interface AgentListItemDto {
  id: string;
  name: string;
  description: string | null;
  toolGrants: StoredAgentToolGrant[];
  icon: string | null;
  tone: string | null;
  imageUrl: string | null;
  createdAt: Date;
  updatedAt: Date;
  aiModel: AgentModelDto;
  lock: AgentLockDto | null;
}

function toAgentDto(agent: Agent, imageMedia: SavedAgent['imageMedia']): AgentDto {
  return {
    id: agent.id,
    userId: agent.userId,
    workspaceId: agent.workspaceId,
    aiModelId: agent.aiModelId,
    name: agent.name,
    description: agent.description,
    systemPrompt: agent.systemPrompt,
    context: agent.context,
    toolGrants: agent.toolGrants,
    defaultDatasetId: agent.defaultDatasetId,
    icon: agent.icon,
    tone: agent.tone,
    imageMediaId: agent.imageMediaId,
    imageUrl: toAgentMarkDto({ icon: agent.icon, tone: agent.tone, imageMedia }).imageUrl,
    settings: agent.settings,
    createdAt: agent.createdAt,
    updatedAt: agent.updatedAt,
  };
}

function toAgentModelDto(aiModel: Pick<AiModel, keyof AgentModelDto>): AgentModelDto {
  return {
    provider: aiModel.provider,
    model: aiModel.model,
    displayName: aiModel.displayName,
  };
}

function toAgentListItemDto({ agent, lock }: ListedAgent): AgentListItemDto {
  return {
    id: agent.id,
    name: agent.name,
    description: agent.description,
    toolGrants: agent.toolGrants,
    icon: agent.icon,
    tone: agent.tone,
    imageUrl: toAgentMarkDto(agent).imageUrl,
    createdAt: agent.createdAt,
    updatedAt: agent.updatedAt,
    aiModel: toAgentModelDto(agent.aiModel),
    lock: toAgentLockDto(lock),
  };
}

export interface AgentResponse {
  agent: AgentDto;
}

export function toAgentResponse({ agent, imageMedia }: SavedAgent): AgentResponse {
  return { agent: toAgentDto(agent, imageMedia) };
}

export interface AgentDetailResponse {
  agent: AgentDetailDto;
}

export function toAgentDetailResponse({
  agent,
  lock,
  lockActions,
}: AgentDetail): AgentDetailResponse {
  return {
    agent: {
      ...toAgentDto(agent, agent.imageMedia),
      aiModel: toAgentModelDto(agent.aiModel),
      lock: toAgentLockDto(lock),
      lockActions: {
        canLock: lockActions.canLock,
        canUnlock: lockActions.canUnlock,
        canApprove: lockActions.canApprove,
        canRevoke: lockActions.canRevoke,
      },
    },
  };
}

export interface AgentListResponse {
  agents: AgentListItemDto[];
  meta: { totalCount: number };
}

export function toAgentListResponse({ agents, totalCount }: AgentList): AgentListResponse {
  return { agents: agents.map(toAgentListItemDto), meta: { totalCount } };
}

export interface AgentMemoryResponse {
  memory: { content: string };
}

export function toAgentMemoryResponse(content: string): AgentMemoryResponse {
  return { memory: { content } };
}

export interface AgentImageUploadResponse {
  mediaId: string;
}

export function toAgentImageUploadResponse({
  mediaId,
}: UploadedAgentImage): AgentImageUploadResponse {
  return { mediaId };
}
