import { and, asc, count, eq, inArray, isNull, sql } from 'drizzle-orm';
import { generateKeyBetween } from 'fractional-indexing';
import { db } from '../db';
import type {
  Dataset,
  DatasetColumn,
  DatasetOrigin,
  DatasetRow,
  DatasetRowData,
  DatasetRowWriter,
} from '../schema';
import { agent, dataset, datasetRow } from '../schema';
import { byteOrderAsc, byteOrderDesc } from '../utils/sort-order';

export type {
  Dataset,
  DatasetColumn,
  DatasetColumnType,
  DatasetOrigin,
  DatasetRow,
  DatasetRowData,
  DatasetRowWriter,
} from '../schema';

/** Keeps tool responses within token budgets and the grid fast. */
export const MAX_COLUMNS_PER_DATASET = 20;
export const MAX_ROWS_PER_DATASET = 1000;
export const MAX_LIST_ROWS_LIMIT = 100;

export type DatasetWithRowCount = Dataset & { rowCount: number };

type DatasetTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export type RowValidationResult = { valid: true } | { valid: false; error: string };

function validateValueForColumn(
  column: DatasetColumn,
  value: string | number | null,
): string | null {
  if (value === null) {
    return null;
  }

  if (column.type === 'number') {
    return typeof value === 'number' ? null : `Column "${column.name}" expects a numeric value`;
  }

  if (column.type === 'select') {
    if (typeof value !== 'string') {
      return `Column "${column.name}" expects a text value`;
    }
    return column.options?.includes(value)
      ? null
      : `"${value}" is not a valid option for column "${column.name}"`;
  }

  // 'date' is stored as ISO yyyy-mm-dd.
  return typeof value === 'string' ? null : `Column "${column.name}" expects a text value`;
}

/** Every write path uses this, so a bad write is an error rather than silent corruption. */
export function validateRowData(
  columns: DatasetColumn[],
  data: DatasetRowData,
): RowValidationResult {
  const columnsById = new Map(columns.map((column) => [column.id, column]));

  for (const [columnId, value] of Object.entries(data)) {
    const column = columnsById.get(columnId);
    if (!column) {
      return { valid: false, error: `Unknown column "${columnId}"` };
    }

    const error = validateValueForColumn(column, value);
    if (error) {
      return { valid: false, error };
    }
  }

  return { valid: true };
}

export function validateColumns(columns: DatasetColumn[]): RowValidationResult {
  if (columns.length > MAX_COLUMNS_PER_DATASET) {
    return {
      valid: false,
      error: `A dataset can have at most ${MAX_COLUMNS_PER_DATASET} columns`,
    };
  }

  const ids = new Set<string>();
  for (const column of columns) {
    if (ids.has(column.id)) {
      return { valid: false, error: `Duplicate column id "${column.id}"` };
    }
    ids.add(column.id);
  }

  return { valid: true };
}

export async function createDataset({
  userId,
  workspaceId,
  name,
  description,
  columns = [],
  origin = 'user',
}: {
  userId: string;
  workspaceId: string;
  name: string;
  description?: string | null;
  columns?: DatasetColumn[];
  origin?: DatasetOrigin;
}): Promise<Dataset> {
  const columnsValidation = validateColumns(columns);
  if (!columnsValidation.valid) {
    throw new Error(columnsValidation.error);
  }

  const [createdDataset] = await db
    .insert(dataset)
    .values({ userId, workspaceId, name, description, columns, origin })
    .returning();

  if (!createdDataset) {
    throw new Error('Failed to create dataset');
  }

  return createdDataset;
}

export async function getDatasetByWorkspaceId({
  datasetId,
  workspaceId,
}: {
  datasetId: string;
  workspaceId: string;
}): Promise<Dataset | null> {
  const datasetRecord = await db.query.dataset.findFirst({
    where: { id: datasetId, workspaceId },
  });

  return datasetRecord ?? null;
}

export async function getDatasetCountByWorkspaceId({
  workspaceId,
}: {
  workspaceId: string;
}): Promise<number> {
  return db.$count(dataset, eq(dataset.workspaceId, workspaceId));
}

export async function getAllDatasetsByWorkspaceId({
  workspaceId,
  limit,
  sort = 'desc',
  offset,
}: {
  workspaceId: string;
  limit?: number;
  sort?: 'asc' | 'desc';
  offset?: number;
}): Promise<DatasetWithRowCount[]> {
  const datasets = await db.query.dataset.findMany({
    where: { workspaceId },
    limit,
    offset,
    orderBy: (t, { desc, asc }) => (sort === 'asc' ? asc(t.createdAt) : desc(t.createdAt)),
  });

  const rowCounts = await getDatasetRowCounts({
    datasetIds: datasets.map((datasetRecord) => datasetRecord.id),
  });

  return datasets.map((datasetRecord) => ({
    ...datasetRecord,
    rowCount: rowCounts.get(datasetRecord.id) ?? 0,
  }));
}

/** Every term must match, so "cake plan" finds "Cake Baking Plan". */
export async function findDatasetsForAgent({
  workspaceId,
  query,
}: {
  workspaceId: string;
  query?: string;
}): Promise<Dataset[]> {
  const searchTerms = query?.split(/\s+/).filter((term) => term.length > 0) ?? [];

  return db.query.dataset.findMany({
    where: {
      workspaceId,
      ...(searchTerms.length > 0
        ? {
            AND: searchTerms.map((term) => ({
              OR: [{ name: { ilike: `%${term}%` } }, { description: { ilike: `%${term}%` } }],
            })),
          }
        : {}),
    },
    orderBy: (t, { desc }) => desc(t.updatedAt),
    limit: MAX_LIST_ROWS_LIMIT,
  });
}

export async function updateDataset({
  datasetId,
  workspaceId,
  name,
  description,
  columns,
}: {
  datasetId: string;
  workspaceId: string;
  name?: string;
  description?: string | null;
  /** Retyping a column leaves existing row values as they are. */
  columns?: DatasetColumn[];
}): Promise<Dataset> {
  if (columns) {
    const columnsValidation = validateColumns(columns);
    if (!columnsValidation.valid) {
      throw new Error(columnsValidation.error);
    }
  }

  return db.transaction(async (tx) => {
    const [existingDataset] = await tx
      .select({ columns: dataset.columns })
      .from(dataset)
      .where(and(eq(dataset.id, datasetId), eq(dataset.workspaceId, workspaceId)))
      .for('update');

    if (!existingDataset) {
      throw new Error('Dataset not found');
    }

    const [updatedDataset] = await tx
      .update(dataset)
      .set({ name, description, columns })
      .where(and(eq(dataset.id, datasetId), eq(dataset.workspaceId, workspaceId)))
      .returning();

    if (!updatedDataset) {
      throw new Error('Dataset not found');
    }

    if (columns) {
      await pruneRemovedColumnsFromRows(tx, datasetId, existingDataset.columns, columns);
    }

    return updatedDataset;
  });
}

/** A leftover key of a removed column would fail validation on the row's next edit. */
async function pruneRemovedColumnsFromRows(
  tx: DatasetTransaction,
  datasetId: string,
  previousColumns: DatasetColumn[],
  currentColumns: DatasetColumn[],
): Promise<void> {
  const currentColumnIds = new Set(currentColumns.map((column) => column.id));
  const removedColumnIds = previousColumns
    .map((column) => column.id)
    .filter((columnId) => !currentColumnIds.has(columnId));

  if (removedColumnIds.length === 0) {
    return;
  }

  const prunedData = removedColumnIds.reduce(
    (rowData, columnId) => sql<DatasetRowData>`${rowData} - ${columnId}`,
    sql<DatasetRowData>`${datasetRow.data}`,
  );

  await tx.update(datasetRow).set({ data: prunedData }).where(eq(datasetRow.datasetId, datasetId));
}

export async function deleteDatasetById({
  datasetId,
  workspaceId,
}: {
  datasetId: string;
  workspaceId: string;
}): Promise<void> {
  await db.transaction(async (tx) => {
    await tx
      .update(agent)
      .set({ defaultDatasetId: null })
      .where(and(eq(agent.defaultDatasetId, datasetId), eq(agent.workspaceId, workspaceId)));
    await tx
      .delete(dataset)
      .where(and(eq(dataset.id, datasetId), eq(dataset.workspaceId, workspaceId)));
  });
}

export async function getDatasetRowCount({ datasetId }: { datasetId: string }): Promise<number> {
  return db.$count(
    datasetRow,
    and(eq(datasetRow.datasetId, datasetId), isNull(datasetRow.deletedAt)),
  );
}

/** Datasets without rows are absent. */
export async function getDatasetRowCounts({
  datasetIds,
}: {
  datasetIds: string[];
}): Promise<Map<string, number>> {
  if (datasetIds.length === 0) {
    return new Map();
  }

  const rows = await db
    .select({ datasetId: datasetRow.datasetId, rowCount: count() })
    .from(datasetRow)
    .where(and(inArray(datasetRow.datasetId, datasetIds), isNull(datasetRow.deletedAt)))
    .groupBy(datasetRow.datasetId);

  return new Map(rows.map((row) => [row.datasetId, row.rowCount]));
}

export type DatasetRowFilter = { columnId: string; value: string | number | null };

/** Excludes soft-deleted rows so an agent can't reprocess a removed one. */
export async function getDatasetRows({
  datasetId,
  filter,
  limit,
}: {
  datasetId: string;
  filter?: DatasetRowFilter;
  limit?: number;
}): Promise<DatasetRow[]> {
  const cappedLimit = limit ? Math.min(limit, MAX_LIST_ROWS_LIMIT) : undefined;

  return db.query.datasetRow.findMany({
    where: {
      datasetId,
      deletedAt: { isNull: true },
      // `filter.value` is a bound parameter.
      ...(filter
        ? {
            RAW: (table) => sql`${table.data} ->> ${filter.columnId} = ${String(filter.value)}`,
          }
        : {}),
    },
    // `id` breaks ties: backfilled rows may share a sort key.
    orderBy: (c) => [byteOrderAsc(c.sortOrder), asc(c.id)],
    limit: cappedLimit,
  });
}

export async function getDatasetRowById({
  datasetId,
  rowId,
}: {
  datasetId: string;
  rowId: string;
}): Promise<DatasetRow | null> {
  const rowRecord = await db.query.datasetRow.findFirst({
    where: { id: rowId, datasetId, deletedAt: { isNull: true } },
  });

  return rowRecord ?? null;
}

/** Locks the dataset row so concurrent appends can't compute colliding sort keys. */
export async function createDatasetRow({
  datasetId,
  workspaceId,
  data,
  writtenBy = 'user',
}: {
  datasetId: string;
  workspaceId: string;
  data: DatasetRowData;
  writtenBy?: DatasetRowWriter;
}): Promise<DatasetRow> {
  return db.transaction(async (tx) => {
    const [lockedDataset] = await tx
      .select()
      .from(dataset)
      .where(and(eq(dataset.id, datasetId), eq(dataset.workspaceId, workspaceId)))
      .for('update');

    if (!lockedDataset) {
      throw new Error('Dataset not found');
    }

    const rowCount = await tx.$count(
      datasetRow,
      and(eq(datasetRow.datasetId, datasetId), isNull(datasetRow.deletedAt)),
    );
    if (rowCount >= MAX_ROWS_PER_DATASET) {
      throw new Error(`Dataset has reached the ${MAX_ROWS_PER_DATASET}-row limit`);
    }

    const validation = validateRowData(lockedDataset.columns, data);
    if (!validation.valid) {
      throw new Error(validation.error);
    }

    const [lastRow] = await tx
      .select({ sortOrder: datasetRow.sortOrder })
      .from(datasetRow)
      .where(eq(datasetRow.datasetId, datasetId))
      .orderBy(byteOrderDesc(datasetRow.sortOrder))
      .limit(1);

    const sortOrder = generateKeyBetween(lastRow?.sortOrder ?? null, null);

    const [createdRow] = await tx
      .insert(datasetRow)
      .values({ datasetId, data, sortOrder, writtenBy })
      .returning();

    if (!createdRow) {
      throw new Error('Failed to create dataset row');
    }

    return createdRow;
  });
}

/** Takes the same dataset lock as appends. `afterRowId` null means move to top. */
export async function moveDatasetRow({
  datasetId,
  workspaceId,
  rowId,
  afterRowId,
  writtenBy = 'user',
}: {
  datasetId: string;
  workspaceId: string;
  rowId: string;
  afterRowId?: string | null;
  writtenBy?: DatasetRowWriter;
}): Promise<DatasetRow> {
  return db.transaction(async (tx) => {
    const [lockedDataset] = await tx
      .select()
      .from(dataset)
      .where(and(eq(dataset.id, datasetId), eq(dataset.workspaceId, workspaceId)))
      .for('update');

    if (!lockedDataset) {
      throw new Error('Dataset not found');
    }

    const rows = await tx
      .select({ id: datasetRow.id, sortOrder: datasetRow.sortOrder })
      .from(datasetRow)
      .where(and(eq(datasetRow.datasetId, datasetId), isNull(datasetRow.deletedAt)))
      .orderBy(byteOrderAsc(datasetRow.sortOrder), asc(datasetRow.id));

    if (!rows.some((row) => row.id === rowId)) {
      throw new Error('Dataset row not found');
    }

    // `generateKeyBetween` throws on equal bounds, so repair duplicate sort keys first.
    if (hasDuplicateSortOrder(rows)) {
      let previousSortOrder: string | null = null;
      for (const row of rows) {
        const renumberedSortOrder = generateKeyBetween(previousSortOrder, null);
        if (renumberedSortOrder !== row.sortOrder) {
          await tx
            .update(datasetRow)
            .set({ sortOrder: renumberedSortOrder })
            .where(eq(datasetRow.id, row.id));
          row.sortOrder = renumberedSortOrder;
        }
        previousSortOrder = row.sortOrder;
      }
    }

    const siblingRows = rows.filter((row) => row.id !== rowId);
    const sortOrder = resolveMoveSortOrder(siblingRows, afterRowId);

    const [movedRow] = await tx
      .update(datasetRow)
      .set({ sortOrder, updatedAt: new Date(), writtenBy })
      .where(and(eq(datasetRow.id, rowId), eq(datasetRow.datasetId, datasetId)))
      .returning();

    if (!movedRow) {
      throw new Error('Failed to move dataset row');
    }

    return movedRow;
  });
}

function hasDuplicateSortOrder(rows: { sortOrder: string }[]): boolean {
  return rows.some((row, index) => index > 0 && row.sortOrder === rows[index - 1]?.sortOrder);
}

// Finding `afterRowId` here also proves it belongs to the dataset and isn't deleted.
function resolveMoveSortOrder(
  siblingRows: { id: string; sortOrder: string }[],
  afterRowId: string | null | undefined,
): string {
  if (!afterRowId) {
    return generateKeyBetween(null, siblingRows[0]?.sortOrder ?? null);
  }

  const afterIndex = siblingRows.findIndex((row) => row.id === afterRowId);
  if (afterIndex === -1) {
    throw new Error('afterRowId does not belong to this dataset');
  }

  const afterRow = siblingRows[afterIndex];
  const nextRow = siblingRows[afterIndex + 1];
  return generateKeyBetween(afterRow?.sortOrder ?? null, nextRow?.sortOrder ?? null);
}

export async function updateDatasetRow({
  datasetId,
  rowId,
  workspaceId,
  data,
  writtenBy = 'user',
}: {
  datasetId: string;
  rowId: string;
  workspaceId: string;
  /** Merged into the row's existing data. */
  data: DatasetRowData;
  writtenBy?: DatasetRowWriter;
}): Promise<DatasetRow> {
  const datasetRecord = await getDatasetByWorkspaceId({ datasetId, workspaceId });
  if (!datasetRecord) {
    throw new Error('Dataset not found');
  }

  const existingRow = await getDatasetRowById({ datasetId, rowId });
  if (!existingRow) {
    throw new Error('Dataset row not found');
  }

  const mergedData = { ...existingRow.data, ...data };
  const validation = validateRowData(datasetRecord.columns, mergedData);
  if (!validation.valid) {
    throw new Error(validation.error);
  }

  const [updatedRow] = await db
    .update(datasetRow)
    .set({ data: mergedData, writtenBy })
    .where(eq(datasetRow.id, rowId))
    .returning();

  if (!updatedRow) {
    throw new Error('Failed to update dataset row');
  }

  return updatedRow;
}

export async function softDeleteDatasetRow({
  datasetId,
  rowId,
  workspaceId,
}: {
  datasetId: string;
  rowId: string;
  workspaceId: string;
}): Promise<void> {
  const datasetRecord = await getDatasetByWorkspaceId({ datasetId, workspaceId });
  if (!datasetRecord) {
    throw new Error('Dataset not found');
  }

  await db
    .update(datasetRow)
    .set({ deletedAt: new Date() })
    .where(and(eq(datasetRow.id, rowId), eq(datasetRow.datasetId, datasetId)));
}
