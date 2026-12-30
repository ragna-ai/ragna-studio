import { foreignKey, index, integer, pgTable, text } from 'drizzle-orm/pg-core';
import { agent } from './agent.schema';
import { primaryIdColumn, timestamps } from './common.schema';
import { folder } from './folder.schema';
import { user } from './user.schema';
import { workspace } from './workspace.schema';

/** Exactly one of createdByUserId / createdByAgentId is set. Set null, so documents outlive their creator. */
export const document = pgTable(
  'documents',
  {
    id: primaryIdColumn,
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    // Null = root level.
    folderId: text('folder_id'),
    title: text('title').notNull(),
    content: text('content').notNull().default(''),
    contentVersion: integer('content_version').notNull().default(1),
    createdByUserId: text('created_by_user_id').references(() => user.id, {
      onDelete: 'set null',
    }),
    createdByAgentId: text('created_by_agent_id').references(() => agent.id, {
      onDelete: 'set null',
    }),
    ...timestamps,
  },
  (table) => [
    index('document_workspaceId_idx').on(table.workspaceId),
    foreignKey({
      columns: [table.workspaceId, table.folderId],
      foreignColumns: [folder.workspaceId, folder.id],
      name: 'documents_folder_workspace_fk',
    }),
  ],
);

export type Document = typeof document.$inferSelect;
export type NewDocument = typeof document.$inferInsert;
