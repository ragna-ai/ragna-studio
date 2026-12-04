import { foreignKey, index, integer, pgTable, text, vector } from 'drizzle-orm/pg-core';
import { agent } from './agent.schema';
import { primaryIdColumn, timestamps } from './common.schema';
import { knowledgeFile } from './knowledge-file.schema';

// LEGACY AGENT CONTEXT CHUNK
// Replaced by `knowledge_chunks`. Nothing reads or writes it any more. The table is dropped in
// the release after the knowledge base migration.
export const legacyAgentContextChunk = pgTable(
  'agent_context_document_chunks',
  {
    id: primaryIdColumn,
    documentId: text('document_id').notNull(),
    agentId: text('agent_id')
      .notNull()
      .references(() => agent.id, { onDelete: 'cascade' }),
    chunkIndex: integer('chunk_index').notNull(),
    content: text('content').notNull(),
    embedding: vector('embedding', { dimensions: 1536 }).notNull(),
    ...timestamps,
  },
  (table) => [
    index('agentContextDocumentChunk_agentId_idx').on(table.agentId),
    // Keeps the name the table had before it pointed at knowledge_files.
    foreignKey({
      columns: [table.documentId],
      foreignColumns: [knowledgeFile.id],
      name: 'agent_context_document_chunks_m1BUIXoTaEy3_fkey',
    }).onDelete('cascade'),
  ],
);
