import type {
  Agent,
  AgentSettings,
  AgentTemplateListItem,
  StoredAgentToolGrant,
} from '@repo/database';
import {
  AgentLockedError,
  createAgent,
  createAgentFromTemplate,
  deleteAgentById,
  getAgentByIdAndWorkspaceId,
  getAgentCountByWorkspaceId,
  getAgentsByWorkspaceId,
  getMemoryByAgentId,
  listAgentTemplates,
  updateAgent,
  upsertMemoryWhileUnlocked,
} from '@repo/database';
import { logger } from '@repo/logger';
import { deleteMediaIfUnreferenced } from '@repo/media';
import { tryCatch } from '@repo/utils';
import {
  AgentLockedException,
  InternalServerErrorException,
  NotFoundException,
} from '../exceptions';
import { throwIfForeignReference } from '../utils/foreign-reference';
import { toKnowledgeRemoveJob } from '@repo/knowledge';
import { relayOutbox } from '@repo/queue';
import { deleteKnowledgeFilesForAgent } from './knowledge-file.service';
import {
  resolveAgentLockActions,
  toAgentLock,
  type AgentLock,
  type AgentLockActions,
  type AgentLockViewer,
} from './agent-lock.service';
import { getOwnedImageMedia } from './media.service';

type AgentWithImageMedia = NonNullable<Awaited<ReturnType<typeof getAgentByIdAndWorkspaceId>>>;

/** Null image when the mark has none. */
export interface SavedAgent {
  agent: Agent;
  imageMedia: AgentWithImageMedia['imageMedia'];
}

export interface AgentDetail {
  agent: AgentWithImageMedia;
  lock: AgentLock | null;
  lockActions: AgentLockActions;
}

/** The workspace guard already proved ownership of `workspaceId`, so no userId check. */
async function loadAgentInWorkspace({
  agentId,
  workspaceId,
}: {
  agentId: string;
  workspaceId: string;
}): Promise<AgentWithImageMedia> {
  const { error, data: agentRecord } = await tryCatch(() =>
    getAgentByIdAndWorkspaceId({ agentId, workspaceId }),
  );

  if (error !== null) {
    logger.error('Failed to load agent', error);
    throw new InternalServerErrorException('Failed to load agent');
  }

  if (!agentRecord) {
    throw new NotFoundException('Agent not found');
  }

  return agentRecord;
}

type AgentListRow = Awaited<ReturnType<typeof getAgentsByWorkspaceId>>[number];

export interface ListedAgent {
  agent: AgentListRow;
  lock: AgentLock | null;
}

export interface AgentList {
  agents: ListedAgent[];
  totalCount: number;
}

export async function listAgentsForWorkspace({
  workspaceId,
  page,
  limit,
  sort,
  searchQuery,
}: {
  workspaceId: string;
  page: number;
  limit: number;
  sort: 'asc' | 'desc';
  searchQuery?: string;
}): Promise<AgentList> {
  const offset = (page - 1) * limit;

  const { error: countError, data: totalCount } = await tryCatch(() =>
    getAgentCountByWorkspaceId({ workspaceId, searchQuery }),
  );

  if (countError !== null || totalCount === null) {
    logger.error('Failed to count agents for workspace', countError);
    throw new InternalServerErrorException('Failed to list agents');
  }

  const { error, data: agents } = await tryCatch(() =>
    getAgentsByWorkspaceId({ workspaceId, limit, sort, offset, searchQuery }),
  );

  if (error !== null || !agents) {
    logger.error('Failed to list agents for workspace', error);
    throw new InternalServerErrorException('Failed to list agents');
  }

  const listedAgents = agents.map((agent) => ({
    agent,
    lock: toAgentLock(agent.lockedVersion),
  }));
  return { agents: listedAgents, totalCount };
}

export async function getAgentForWorkspace({
  workspaceId,
  agentId,
  viewer,
}: {
  workspaceId: string;
  agentId: string;
  viewer: AgentLockViewer;
}): Promise<AgentDetail> {
  const agent = await loadAgentInWorkspace({ agentId, workspaceId });
  const { lockedVersion } = agent;
  const lockActions = await resolveAgentLockActions({ viewer, workspaceId, lockedVersion });
  return { agent, lock: toAgentLock(lockedVersion), lockActions };
}

export interface CreateAgentInput {
  workspaceId: string;
  userId: string;
  name: string;
  description?: string;
  aiModelId: string;
  systemPrompt: string;
  context?: string | null;
  toolGrants?: StoredAgentToolGrant[];
  defaultDatasetId?: string | null;
  icon?: string | null;
  tone?: string | null;
  imageMediaId?: string | null;
  settings?: AgentSettings;
}

export async function createAgentForWorkspace(input: CreateAgentInput): Promise<SavedAgent> {
  const { userId, workspaceId, imageMediaId } = input;
  const imageMedia = imageMediaId
    ? await getOwnedImageMedia({ userId, workspaceId, mediaId: imageMediaId })
    : null;

  const { error, data: createdAgent } = await tryCatch(() => createAgent(input));

  if (error !== null) {
    throwIfForeignReference(error);
  }

  if (error !== null || !createdAgent) {
    logger.error('Failed to create agent', error);
    throw new InternalServerErrorException('Failed to create agent');
  }

  return { agent: createdAgent, imageMedia };
}

export interface CreateAgentFromTemplateInput {
  workspaceId: string;
  userId: string;
  templateId: string;
}

/** 404 for an unknown template. */
export async function createAgentFromTemplateForWorkspace(
  input: CreateAgentFromTemplateInput,
): Promise<SavedAgent> {
  const { error, data: createdAgent } = await tryCatch(() => createAgentFromTemplate(input));

  if (error !== null) {
    logger.error('Failed to create agent from template', error);
    throw new InternalServerErrorException('Failed to create agent');
  }

  if (!createdAgent) {
    throw new NotFoundException('Agent template not found');
  }

  return { agent: createdAgent, imageMedia: null };
}

export async function listAgentTemplatesForUser(): Promise<AgentTemplateListItem[]> {
  const { error, data: templates } = await tryCatch(() => listAgentTemplates());

  if (error !== null || !templates) {
    logger.error('Failed to list agent templates', error);
    throw new InternalServerErrorException('Failed to list agent templates');
  }

  return templates;
}

export interface UpdateAgentInput {
  userId: string;
  workspaceId: string;
  agentId: string;
  name?: string;
  description?: string;
  aiModelId?: string;
  systemPrompt?: string;
  context?: string | null;
  toolGrants?: StoredAgentToolGrant[];
  defaultDatasetId?: string | null;
  icon?: string | null;
  tone?: string | null;
  imageMediaId?: string | null;
  settings?: AgentSettings;
}

export async function updateAgentForWorkspace(input: UpdateAgentInput): Promise<SavedAgent> {
  const { userId, workspaceId, agentId } = input;
  const previousAgent = await loadAgentInWorkspace({ agentId, workspaceId });

  if (input.imageMediaId) {
    await getOwnedImageMedia({ userId, workspaceId, mediaId: input.imageMediaId });
  }

  const { error, data: updatedAgent } = await tryCatch(() =>
    updateAgent({
      agentId,
      workspaceId,
      name: input.name,
      description: input.description,
      aiModelId: input.aiModelId,
      systemPrompt: input.systemPrompt,
      context: input.context,
      toolGrants: input.toolGrants,
      defaultDatasetId: input.defaultDatasetId,
      icon: input.icon,
      tone: input.tone,
      imageMediaId: input.imageMediaId,
      settings: input.settings,
    }),
  );

  if (error instanceof AgentLockedError) {
    throw new AgentLockedException();
  }

  if (error !== null) {
    throwIfForeignReference(error);
    logger.error('Failed to update agent', error);
    throw new InternalServerErrorException('Failed to update agent');
  }

  if (!updatedAgent) {
    throw new NotFoundException('Agent not found');
  }

  const replacedImageMediaId = previousAgent.imageMediaId;
  if (input.imageMediaId !== undefined && replacedImageMediaId) {
    await deleteMediaIfUnreferenced({ mediaIds: [replacedImageMediaId] });
  }

  const { imageMedia } = await loadAgentInWorkspace({ agentId, workspaceId });
  return { agent: updatedAgent, imageMedia };
}

/** R2 objects don't cascade with the row, so clean them up first. */
export async function deleteAgentForWorkspace({
  workspaceId,
  agentId,
}: {
  workspaceId: string;
  agentId: string;
}): Promise<void> {
  const agentRecord = await loadAgentInWorkspace({ agentId, workspaceId });
  if (agentRecord.lockedVersionId) {
    throw new AgentLockedException();
  }

  await deleteKnowledgeFilesForAgent({ agentId: agentRecord.id });

  const { error } = await tryCatch(() =>
    deleteAgentById({
      agentId: agentRecord.id,
      workspaceId,
      toKnowledgeRemoveJob,
    }),
  );
  if (error instanceof AgentLockedError) {
    throw new AgentLockedException();
  }
  if (error !== null) {
    logger.error('Failed to delete agent', error);
    throw new InternalServerErrorException('Failed to delete agent');
  }

  await relayOutbox();

  if (agentRecord.imageMediaId) {
    await deleteMediaIfUnreferenced({ mediaIds: [agentRecord.imageMediaId] });
  }
}

export async function getAgentMemoryForWorkspace({
  workspaceId,
  agentId,
}: {
  workspaceId: string;
  agentId: string;
}): Promise<string> {
  await loadAgentInWorkspace({ agentId, workspaceId });

  const { error, data: memory } = await tryCatch(() => getMemoryByAgentId({ agentId }));

  if (error !== null) {
    logger.error('Failed to get agent memory', error);
    throw new InternalServerErrorException('Failed to get agent memory');
  }

  return memory?.content ?? '';
}

export async function replaceAgentMemoryForWorkspace({
  workspaceId,
  agentId,
  content,
}: {
  workspaceId: string;
  agentId: string;
  content: string;
}): Promise<string> {
  await loadAgentInWorkspace({ agentId, workspaceId });

  const { error, data: memory } = await tryCatch(() =>
    upsertMemoryWhileUnlocked({ agentId, content }),
  );

  if (error instanceof AgentLockedError) throw new AgentLockedException();
  if (error !== null || !memory) {
    logger.error('Failed to update agent memory', error);
    throw new InternalServerErrorException('Failed to update agent memory');
  }

  return memory.content;
}
