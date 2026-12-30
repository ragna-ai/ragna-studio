import type { StoredAgentToolGrant } from '@repo/database/schema';
import { logger } from '@repo/logger';
import type { ToolSet, UIMessageStreamWriter } from 'ai';
import type { KnowledgeEngine, KnowledgeScope } from '@repo/knowledge';
import { agentToolGrantSchema, type AgentToolGrant, type AgentToolId } from './agent-tool-catalog';
import { cloudDriveToolDefinitions } from './cloud-drive.tools';
import { datasetToolDefinitions } from './dataset.tools';
import { documentToolDefinitions } from './document.tools';
import { imageGenToolDefinition } from './image-gen.tool';
import { knowledgeToolDefinitions } from './knowledge.tools';
import { linkedinDraftToolDefinition } from './linkedin-draft.tool';
import { memoryToolDefinition } from './memory.tool';
import { taskToolDefinitions } from './task.tools';
import { thinkToolDefinition } from './think.tool';
import { videoGenToolDefinition } from './video-gen.tool';
import { webBrowserToolDefinition } from './web-browser.tool';
import { filterByAccess, toAgentTools, type AnyToolDefinition } from './tool-definition';
import { webSearchToolDefinition } from './web-search.tool';

export interface AgentToolContext {
  userId: string;
  agentId: string;
  workspaceId: string;
  /** True inside the worker: video and image tools then run inline. */
  runsInWorker?: boolean;
  /** Gives the search tools without a grant. The model never sees the ids. */
  knowledgeScope?: KnowledgeScope;
  knowledgeEngine?: KnowledgeEngine;
  /** Task tools refuse to create tasks while this is set. */
  inTaskRun?: boolean;
  /** Absent in workflows, which have no chat UI. */
  writer?: UIMessageStreamWriter;
}

type AgentToolDefinitions = (ctx: Omit<AgentToolContext, 'userId'>) => readonly AnyToolDefinition[];

const agentToolDefinitions = {
  think: () => [thinkToolDefinition],
  datasets: () => datasetToolDefinitions,
  webSearch: () => [webSearchToolDefinition],
  webBrowser: () => [webBrowserToolDefinition],
  memory: (ctx) => [memoryToolDefinition({ agentId: ctx.agentId })],
  linkedinDraft: () => [linkedinDraftToolDefinition],
  'google-drive': () => cloudDriveToolDefinitions('google-drive'),
  documents: (ctx) => documentToolDefinitions({ agentId: ctx.agentId }),
  tasks: (ctx) => taskToolDefinitions({ agentId: ctx.agentId, inTaskRun: ctx.inTaskRun }),
  imageGen: (ctx) => [imageGenToolDefinition({ runsInWorker: ctx.runsInWorker ?? false })],
  videoGen: (ctx) => [videoGenToolDefinition({ runsInWorker: ctx.runsInWorker ?? false })],
} satisfies Record<AgentToolId, AgentToolDefinitions>;

function parseStoredGrants(storedGrants: readonly StoredAgentToolGrant[]): AgentToolGrant[] {
  const grants: AgentToolGrant[] = [];
  const skippedIds: string[] = [];
  for (const stored of storedGrants) {
    const parsed = agentToolGrantSchema.safeParse(stored);
    if (parsed.success) grants.push(parsed.data);
    else skippedIds.push(stored.id);
  }
  if (skippedIds.length > 0) logger.warn('Skipped invalid agent tool grants', skippedIds);
  return grants;
}

function grantedDefinitions(
  grant: AgentToolGrant,
  ctx: Omit<AgentToolContext, 'userId'>,
): readonly AnyToolDefinition[] {
  const buildDefinitions: AgentToolDefinitions = agentToolDefinitions[grant.id];
  const definitions = buildDefinitions(ctx);
  return 'access' in grant ? filterByAccess(definitions, grant.access) : definitions;
}

export function listGrantedToolDefinitions(
  storedGrants: readonly StoredAgentToolGrant[],
  ctx: Omit<AgentToolContext, 'userId'>,
): AnyToolDefinition[] {
  return parseStoredGrants(storedGrants).flatMap((grant) => grantedDefinitions(grant, ctx));
}

/** Invalid stored grants are skipped and logged once. */
export function buildAgentToolset(
  storedGrants: readonly StoredAgentToolGrant[],
  ctx: AgentToolContext,
): ToolSet {
  const definitions = listGrantedToolDefinitions(storedGrants, ctx);
  const retrievalDefinitions = ctx.knowledgeScope
    ? knowledgeToolDefinitions({ scope: ctx.knowledgeScope, engine: ctx.knowledgeEngine })
    : [];

  return toAgentTools([...definitions, ...retrievalDefinitions], {
    toolContext: { userId: ctx.userId, workspaceId: ctx.workspaceId, origin: 'agent' },
    writer: ctx.writer,
    logFields: { agentId: ctx.agentId },
  });
}
