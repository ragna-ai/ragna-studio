import { foreignKey, index, pgTable, text, unique } from 'drizzle-orm/pg-core';
import { agent } from './agent.schema';
import { primaryIdColumn, timestamps } from './common.schema';
import { workspace } from './workspace.schema';

// KNOWLEDGE BASE

/** A set of files an agent can search. Every agent has exactly one today. */
export const knowledgeBase = pgTable(
  'knowledge_bases',
  {
    id: primaryIdColumn,
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    ...timestamps,
  },
  (table) => [
    index('knowledgeBase_workspaceId_idx').on(table.workspaceId),
    unique('knowledge_bases_workspace_id_unique').on(table.workspaceId, table.id),
  ],
);

export type KnowledgeBase = typeof knowledgeBase.$inferSelect;
export type NewKnowledgeBase = typeof knowledgeBase.$inferInsert;

// AGENT KNOWLEDGE BASE

/**
 * Links an agent to its knowledge base. Both unique constraints enforce one knowledge base per
 * agent and one agent per knowledge base. Sharing drops the second, several per agent the first.
 */
export const agentKnowledgeBase = pgTable(
  'agent_knowledge_bases',
  {
    id: primaryIdColumn,
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    agentId: text('agent_id').notNull(),
    knowledgeBaseId: text('knowledge_base_id').notNull(),
    ...timestamps,
  },
  (table) => [
    unique('agent_knowledge_bases_agent_id_unique').on(table.agentId),
    unique('agent_knowledge_bases_knowledge_base_id_unique').on(table.knowledgeBaseId),
    foreignKey({
      columns: [table.workspaceId, table.agentId],
      foreignColumns: [agent.workspaceId, agent.id],
      name: 'agent_knowledge_bases_agent_workspace_fk',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.workspaceId, table.knowledgeBaseId],
      foreignColumns: [knowledgeBase.workspaceId, knowledgeBase.id],
      name: 'agent_knowledge_bases_knowledge_base_workspace_fk',
    }).onDelete('cascade'),
  ],
);

export type AgentKnowledgeBase = typeof agentKnowledgeBase.$inferSelect;
export type NewAgentKnowledgeBase = typeof agentKnowledgeBase.$inferInsert;
