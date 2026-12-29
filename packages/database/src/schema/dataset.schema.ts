import { index, jsonb, pgTable, text, unique } from 'drizzle-orm/pg-core';
import { primaryIdColumn, timestamps } from './common.schema';
import { user } from './user.schema';
import { workspace } from './workspace.schema';

export type DatasetColumnType = 'text' | 'number' | 'date' | 'select';

export interface DatasetColumn {
  id: string;
  name: string;
  type: DatasetColumnType;
  /**
   * Only meaningful for `type: 'select'`. Values a row's data may hold for
   * this column.
   */
  options?: string[];
}

/**
 * 'user' = created via the grid, 'agent' = created by a tool call
 * (datasetCreate), 'mcp' = created by an MCP client.
 * Purely a UI badge; ownership/access is unaffected.
 */
export type DatasetOrigin = 'user' | 'agent' | 'mcp';

/**
 * Keyed by column id (not name), so renaming a column never breaks data
 * already stored in a row.
 */
export type DatasetRowData = Record<string, string | number | null>;

/**
 * Who last wrote a row's data: the grid shows a badge
 * on 'mcp' rows. Set on create, update and move.
 */
export type DatasetRowWriter = 'user' | 'agent' | 'mcp';

const emptyColumns: DatasetColumn[] = [];

// DATASET

export const dataset = pgTable(
  'datasets',
  {
    id: primaryIdColumn,
    userId: text('user_id').references(() => user.id, { onDelete: 'set null' }),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    description: text('description'),
    origin: text('origin').notNull().$type<DatasetOrigin>().default('user'),
    columns: jsonb('columns').notNull().$type<DatasetColumn[]>().default(emptyColumns),
    ...timestamps,
  },
  (table) => [
    index('dataset_userId_idx').on(table.userId),
    index('dataset_workspaceId_idx').on(table.workspaceId),
    unique('datasets_workspace_id_unique').on(table.workspaceId, table.id),
  ],
);

export type Dataset = typeof dataset.$inferSelect;
export type NewDataset = typeof dataset.$inferInsert;

// DATASET ROW

export const datasetRow = pgTable(
  'dataset_rows',
  {
    id: primaryIdColumn,
    datasetId: text('dataset_id')
      .notNull()
      .references(() => dataset.id, { onDelete: 'cascade' }),
    // Row-level semantics, not just bookkeeping: createdAt/updatedAt answer
    // "when was this task added / last touched"; a soft delete via
    // deletedAt means a removed row can never be resurrected or
    // double-processed by an agent (see dataset.repo.ts read paths).
    data: jsonb('data').notNull().$type<DatasetRowData>().default({}),
    // Fractional-index rank (same pattern as task.sortOrder): assigned once,
    // atomically, at creation time under a dataset-row lock (see
    // `createDatasetRow`), so row order reflects true creation order even
    // when several rows are created concurrently (e.g. an agent appending a
    // multi-step plan in one turn). createdAt can't be used for this: rows
    // created concurrently can commit out of the order they were requested.
    sortOrder: text('sort_order').notNull(),
    writtenBy: text('written_by').notNull().$type<DatasetRowWriter>().default('user'),
    ...timestamps,
  },
  (table) => [index('datasetRow_datasetId_idx').on(table.datasetId)],
);

export type DatasetRow = typeof datasetRow.$inferSelect;
export type NewDatasetRow = typeof datasetRow.$inferInsert;
