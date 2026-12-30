import {
  type AnyPgColumn,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { aiModel, type AiModel } from './aimodel.schema';
import { primaryIdColumn, timestamps } from './common.schema';
import { dataset } from './dataset.schema';
import { media } from './media.schema';
import { user } from './user.schema';
import { workspace } from './workspace.schema';

/** 'none' is sent to explicitly disable reasoning; unset leaves the provider default. */
export const agentReasoningEffortValues = ['none', 'low', 'medium', 'high'] as const;
export type AgentReasoningEffort = (typeof agentReasoningEffortValues)[number];

export interface AgentSettings {
  temperature?: number | null;
  maxOutputTokens?: number | null;
  /** Unset sends nothing, so the provider default applies. */
  reasoning?: AgentReasoningEffort | null;
}

/** Shape only; @repo/ai validates ids and access. */
export interface StoredAgentToolGrant {
  id: string;
  access?: string;
}

// No default temperature: Anthropic is deprecating it.
const defaultAgentSettings: AgentSettings = {
  temperature: undefined,
  maxOutputTokens: undefined,
};

export const getDefaultAgentSettings = (): AgentSettings => {
  return { ...defaultAgentSettings };
};

export const getDefaultAgentSettingsJson = (): string => {
  return JSON.stringify(getDefaultAgentSettings());
};

export const agent = pgTable(
  'agents',
  {
    id: primaryIdColumn,
    userId: text('user_id').references(() => user.id, { onDelete: 'set null' }),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    aiModelId: text('ai_model_id')
      .notNull()
      .references(() => aiModel.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    description: text('description'),
    systemPrompt: text('system_prompt').notNull(),
    // Background knowledge, separate from `systemPrompt`.
    context: text('context'),
    toolGrants: jsonb('tool_grants').notNull().$type<StoredAgentToolGrant[]>().default([]),
    // Soft pin: the agent works without it once the dataset is gone.
    defaultDatasetId: text('default_dataset_id'),
    // Null means derived from the agent id.
    icon: text('icon'),
    tone: text('tone'),
    // Cleared, not cascaded, when the media row goes.
    imageMediaId: text('image_media_id').references(() => media.id, { onDelete: 'set null' }),
    settings: jsonb('settings')
      .notNull()
      .$type<AgentSettings>()
      .$defaultFn(() => getDefaultAgentSettings()),
    // Null means unlocked.
    lockedVersionId: text('locked_version_id'),
    ...timestamps,
  },
  (table) => [
    index('agent_userId_idx').on(table.userId),
    index('agent_aiModelId_idx').on(table.aiModelId),
    index('agent_workspaceId_idx').on(table.workspaceId),
    index('agent_defaultDatasetId_idx').on(table.defaultDatasetId),
    index('agent_imageMediaId_idx').on(table.imageMediaId),
    unique('agents_workspace_id_unique').on(table.workspaceId, table.id),
    foreignKey({
      columns: [table.workspaceId, table.defaultDatasetId],
      foreignColumns: [dataset.workspaceId, dataset.id],
      name: 'agents_default_dataset_workspace_fk',
    }),
    foreignKey({
      columns: [table.workspaceId, table.lockedVersionId],
      foreignColumns: [agentVersion.workspaceId, agentVersion.id],
      name: 'agents_locked_version_workspace_fk',
    }),
  ],
);

export type Agent = typeof agent.$inferSelect;
export type NewAgent = typeof agent.$inferInsert;

/** Written out, not picked from `Agent`, to avoid a type cycle. */
export interface AgentVersionConfig {
  aiModelId: string;
  systemPrompt: string;
  context: string | null;
  toolGrants: StoredAgentToolGrant[];
  defaultDatasetId: string | null;
  settings: AgentSettings;
}

/** `config` and `knowledgeDocumentIds` never change after insert. History columns are written once. */
export const agentVersion = pgTable(
  'agent_versions',
  {
    id: primaryIdColumn,
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    // Versions outlive their agent. The return type breaks a type cycle.
    agentId: text('agent_id').references((): AnyPgColumn => agent.id, { onDelete: 'set null' }),
    versionNumber: integer('version_number').notNull(),
    config: jsonb('config').notNull().$type<AgentVersionConfig>(),
    // No FK: a knowledge file may be deleted after an unlock.
    knowledgeDocumentIds: text('knowledge_document_ids').array().notNull(),
    lockedByUserId: text('locked_by_user_id').references(() => user.id, { onDelete: 'set null' }),
    lockedAt: timestamp('locked_at', { precision: 3 }).notNull(),
    approvedByUserId: text('approved_by_user_id').references(() => user.id, {
      onDelete: 'set null',
    }),
    approvedAt: timestamp('approved_at', { precision: 3 }),
    revokedByUserId: text('revoked_by_user_id').references(() => user.id, {
      onDelete: 'set null',
    }),
    revokedAt: timestamp('revoked_at', { precision: 3 }),
    unlockedByUserId: text('unlocked_by_user_id').references(() => user.id, {
      onDelete: 'set null',
    }),
    unlockedAt: timestamp('unlocked_at', { precision: 3 }),
    createdAt: timestamps.createdAt,
  },
  (table) => [
    index('agentVersion_workspaceId_idx').on(table.workspaceId),
    uniqueIndex('agentVersion_agentId_versionNumber_idx').on(table.agentId, table.versionNumber),
    unique('agent_versions_workspace_id_unique').on(table.workspaceId, table.id),
  ],
);

export type AgentVersion = typeof agentVersion.$inferSelect;
export type NewAgentVersion = typeof agentVersion.$inferInsert;

export type AgentWithAiModel = Agent & { aiModel: AiModel };

export const agentTemplate = pgTable(
  'agent_templates',
  {
    id: primaryIdColumn,
    aiModelId: text('ai_model_id')
      .notNull()
      .references(() => aiModel.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    description: text('description'),
    systemPrompt: text('system_prompt').notNull(),
    toolGrants: jsonb('tool_grants').notNull().$type<StoredAgentToolGrant[]>().default([]),
    settings: jsonb('settings')
      .notNull()
      .$type<AgentSettings>()
      .$defaultFn(() => getDefaultAgentSettings()),
    ...timestamps,
  },
  (table) => [index('agent_template_aiModelId_idx').on(table.aiModelId)],
);

export type AgentTemplate = typeof agentTemplate.$inferSelect;
