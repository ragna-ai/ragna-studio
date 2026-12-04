import { sql } from 'drizzle-orm';
import { index, integer, pgTable, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';
import { primaryIdColumn, timestamps } from './common.schema';
import { tsvector, unsizedVector } from './knowledge-column-types';
import { knowledgeBase } from './knowledge-base.schema';
import { knowledgeFile } from './knowledge-file.schema';

export type KnowledgeIndexVersionState = 'active' | 'target' | 'retired';
export type KnowledgeOutboxKind = 'ingest' | 'remove';

// KNOWLEDGE INDEX VERSION
// Embedding profile plus chunker version, e.g. `openai-small@2`. Search reads the `active`
// version. A switch builds the `target` version beside it.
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

// KNOWLEDGE CHUNK
// Retrieval unit of the ragna engine: one embedded passage of a file. `embedding` has no fixed
// dimensions so index versions with different embedding sizes can coexist.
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

// KNOWLEDGE OUTBOX
// Work to send to the engine, written in the same transaction as the change. No foreign keys:
// a `remove` entry outlives the file and knowledge base it names.
export const knowledgeOutbox = pgTable(
  'knowledge_outbox',
  {
    id: primaryIdColumn,
    kind: text('kind').notNull().$type<KnowledgeOutboxKind>(),
    fileId: text('file_id').notNull(),
    knowledgeBaseId: text('knowledge_base_id').notNull(),
    attempts: integer('attempts').notNull().default(0),
    processedAt: timestamp('processed_at', { precision: 3 }),
    createdAt: timestamps.createdAt,
  },
  (table) => [index('knowledgeOutbox_processedAt_idx').on(table.processedAt)],
);

export type KnowledgeOutboxEntry = typeof knowledgeOutbox.$inferSelect;
