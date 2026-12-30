import { sql } from 'drizzle-orm';
import { index, integer, pgTable, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { primaryIdColumn, timestamps } from './common.schema';
import { tsvector, unsizedVector } from './knowledge-column-types';
import { knowledgeBase } from './knowledge-base.schema';
import { knowledgeFile } from './knowledge-file.schema';

export type KnowledgeIndexVersionState = 'active' | 'target' | 'retired';

/** Embedding profile plus chunker version. Search reads `active` while a switch builds `target`. */
export const knowledgeIndexVersion = pgTable(
  'knowledge_index_versions',
  {
    id: text('id').primaryKey(),
    state: text('state').notNull().$type<KnowledgeIndexVersionState>(),
    createdAt: timestamps.createdAt,
    updatedAt: timestamps.updatedAt,
  },
  (table) => [
    uniqueIndex('knowledgeIndexVersion_active_idx')
      .on(table.state)
      .where(sql`${table.state} = 'active'`),
    uniqueIndex('knowledgeIndexVersion_target_idx')
      .on(table.state)
      .where(sql`${table.state} = 'target'`),
  ],
);

export type KnowledgeIndexVersion = typeof knowledgeIndexVersion.$inferSelect;

/** No fixed dimensions so index versions can coexist. */
export const knowledgeChunk = pgTable(
  'knowledge_chunks',
  {
    id: primaryIdColumn,
    knowledgeBaseId: text('knowledge_base_id')
      .notNull()
      .references(() => knowledgeBase.id, { onDelete: 'cascade' }),
    fileId: text('file_id')
      .notNull()
      .references(() => knowledgeFile.id, { onDelete: 'cascade' }),
    chunkIndex: integer('chunk_index').notNull(),
    headingPath: text('heading_path')
      .array()
      .notNull()
      .default(sql`'{}'`),
    content: text('content').notNull(),
    embedding: unsizedVector('embedding').notNull(),
    indexVersion: text('index_version').notNull(),
    search: tsvector('search').generatedAlwaysAs(sql`to_tsvector('simple', content)`),
    ...timestamps,
  },
  (table) => [
    index('knowledgeChunk_knowledgeBaseId_indexVersion_idx').on(
      table.knowledgeBaseId,
      table.indexVersion,
    ),
    index('knowledgeChunk_fileId_idx').on(table.fileId),
    index('knowledgeChunk_search_idx').using('gin', table.search),
  ],
);

export type KnowledgeChunk = typeof knowledgeChunk.$inferSelect;
export type NewKnowledgeChunk = typeof knowledgeChunk.$inferInsert;
