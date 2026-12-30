import { index, jsonb, pgTable, text, unique } from 'drizzle-orm/pg-core';
import { primaryIdColumn, timestamps } from './common.schema';
import { user } from './user.schema';
import { workspace } from './workspace.schema';

export type DatasetColumnType = 'text' | 'number' | 'date' | 'select';

export interface DatasetColumn {
  id: string;
  name: string;
  type: DatasetColumnType;
  options?: string[];
}

/** UI badge only, access is unaffected. */
export type DatasetOrigin = 'user' | 'agent' | 'mcp';

/** Keyed by column id, so renaming a column keeps the data. */
export type DatasetRowData = Record<string, string | number | null>;

/** The grid badges 'mcp' rows. */
export type DatasetRowWriter = 'user' | 'agent' | 'mcp';

const emptyColumns: DatasetColumn[] = [];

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

export const datasetRow = pgTable(
  'dataset_rows',
  {
    id: primaryIdColumn,
    datasetId: text('dataset_id')
      .notNull()
      .references(() => dataset.id, { onDelete: 'cascade' }),
    // Soft delete, so an agent can never reprocess a removed row.
    data: jsonb('data').notNull().$type<DatasetRowData>().default({}),
    // Fractional-index rank assigned under a lock: createdAt can commit out of request order.
    sortOrder: text('sort_order').notNull(),
    writtenBy: text('written_by').notNull().$type<DatasetRowWriter>().default('user'),
    ...timestamps,
  },
  (table) => [index('datasetRow_datasetId_idx').on(table.datasetId)],
);

export type DatasetRow = typeof datasetRow.$inferSelect;
export type NewDatasetRow = typeof datasetRow.$inferInsert;
