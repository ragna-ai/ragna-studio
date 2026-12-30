import { boolean, foreignKey, index, integer, pgTable, text } from 'drizzle-orm/pg-core';
import { primaryIdColumn, timestamps } from './common.schema';
import { knowledgeBase } from './knowledge-base.schema';

export type KnowledgeFileStatus = 'pending' | 'ingesting' | 'ready' | 'failed';

/** A replaced file reuses its row and is re-ingested under the same id. */
export const knowledgeFile = pgTable(
  'knowledge_files',
  {
    id: primaryIdColumn,
    workspaceId: text('workspace_id').notNull(),
    knowledgeBaseId: text('knowledge_base_id').notNull(),
    name: text('name').notNull(),
    storageKey: text('storage_key').notNull(),
    mimeType: text('mime_type').notNull(),
    fileSize: integer('file_size').notNull(),
    status: text('status').notNull().$type<KnowledgeFileStatus>().default('pending'),
    extractedText: text('extracted_text'),
    isTruncated: boolean('is_truncated').notNull().default(false),
    errorMessage: text('error_message'),
    contentHash: text('content_hash'),
    engine: text('engine'),
    engineRef: text('engine_ref'),
    ...timestamps,
  },
  (table) => [
    index('knowledgeFile_knowledgeBaseId_idx').on(table.knowledgeBaseId),
    foreignKey({
      columns: [table.workspaceId, table.knowledgeBaseId],
      foreignColumns: [knowledgeBase.workspaceId, knowledgeBase.id],
      name: 'knowledge_files_knowledge_base_workspace_fk',
    }).onDelete('cascade'),
  ],
);

export type KnowledgeFile = typeof knowledgeFile.$inferSelect;
export type NewKnowledgeFile = typeof knowledgeFile.$inferInsert;
