import type { Dataset, DatasetColumn, DatasetRow, DatasetWithRowCount } from '@repo/database';
import {
  createDataset,
  createDatasetRow,
  deleteDatasetById,
  getAllDatasetsByWorkspaceId,
  getDatasetByWorkspaceId,
  getDatasetCountByWorkspaceId,
  getDatasetRowById,
  getDatasetRows,
  moveDatasetRow,
  softDeleteDatasetRow,
  updateDataset,
  updateDatasetRow,
} from '@repo/database';
import type { TabularExport } from '@repo/export';
import { toCsv, toMarkdown, toPdf, toXlsx } from '@repo/export';
import { logger } from '@repo/logger';
import { tryCatch } from '@repo/utils';
import {
  BadRequestException,
  InternalServerErrorException,
  NotFoundException,
} from '../exceptions';

export interface DatasetListMeta {
  totalCount: number;
}

/** The access check for every dataset endpoint: 404 outside the workspace. */
async function loadOwnedDataset({
  workspaceId,
  datasetId,
}: {
  workspaceId: string;
  datasetId: string;
}): Promise<Dataset> {
  const { error, data: datasetRecord } = await tryCatch(() =>
    getDatasetByWorkspaceId({ datasetId, workspaceId }),
  );

  if (error !== null) {
    logger.error('Failed to load dataset', error);
    throw new InternalServerErrorException('Failed to load dataset');
  }

  if (!datasetRecord) {
    throw new NotFoundException('Dataset not found');
  }

  return datasetRecord;
}

export async function listDatasets({
  workspaceId,
  page = 1,
  limit = 10,
  sort = 'desc',
}: {
  workspaceId: string;
  page?: number;
  limit?: number;
  sort?: 'asc' | 'desc';
}): Promise<{ datasets: DatasetWithRowCount[]; meta: DatasetListMeta }> {
  const offset = (page - 1) * limit;

  const { error: countError, data: totalCount } = await tryCatch(() =>
    getDatasetCountByWorkspaceId({ workspaceId }),
  );

  if (countError !== null || totalCount === null) {
    logger.error('Failed to count datasets', countError);
    throw new InternalServerErrorException('Failed to count datasets');
  }

  const { error, data: datasets } = await tryCatch(() =>
    getAllDatasetsByWorkspaceId({ workspaceId, limit, sort, offset }),
  );

  if (error !== null || !datasets) {
    logger.error('Failed to list datasets', error);
    throw new InternalServerErrorException('Failed to list datasets');
  }

  return { datasets, meta: { totalCount } };
}

export async function createDatasetForUser({
  workspaceId,
  userId,
  name,
  description,
  columns,
}: {
  workspaceId: string;
  userId: string;
  name: string;
  description?: string;
  columns?: DatasetColumn[];
}): Promise<Dataset> {
  const { error, data: createdDataset } = await tryCatch(() =>
    createDataset({ userId, workspaceId, name, description, columns }),
  );

  if (error !== null || !createdDataset) {
    logger.error('Failed to create dataset', error);
    throw new BadRequestException(error?.message ?? 'Failed to create dataset');
  }

  return createdDataset;
}

export async function getDataset({
  workspaceId,
  datasetId,
}: {
  workspaceId: string;
  datasetId: string;
}): Promise<Dataset> {
  return loadOwnedDataset({ workspaceId, datasetId });
}

export type DatasetExportFormat = 'csv' | 'xlsx' | 'pdf' | 'md';

export interface DatasetExportFile {
  bytes: Uint8Array;
  contentType: string;
  filename: string;
}

const DATASET_EXPORT_WRITERS: Record<
  DatasetExportFormat,
  (input: TabularExport) => Promise<{ bytes: Uint8Array; contentType: string }>
> = {
  csv: toCsv,
  xlsx: toXlsx,
  pdf: toPdf,
  md: toMarkdown,
};

const DATASET_EXPORT_FILE_EXTENSION: Record<DatasetExportFormat, string> = {
  csv: 'csv',
  xlsx: 'xlsx',
  pdf: 'pdf',
  md: 'md',
};

// Falls back to a generic name when nothing is left.
function slugifyDatasetName(name: string): string {
  const slug = name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

  return slug.length > 0 ? slug : 'dataset';
}

function toDatasetExportFilename(datasetName: string, format: DatasetExportFormat): string {
  const exportDate = new Date().toISOString().slice(0, 10);
  return `${slugifyDatasetName(datasetName)}-${exportDate}.${DATASET_EXPORT_FILE_EXTENSION[format]}`;
}

/** Cell values are resolved by column id, not name. */
function toTabularExport(datasetRecord: Dataset, rows: DatasetRow[]): TabularExport {
  return {
    title: datasetRecord.name,
    columns: datasetRecord.columns.map((column) => ({ name: column.name, type: column.type })),
    rows: rows.map((row) => datasetRecord.columns.map((column) => row.data[column.id] ?? null)),
  };
}

/** Synchronous: datasets are size-capped. */
export async function exportDataset({
  workspaceId,
  datasetId,
  format,
}: {
  workspaceId: string;
  datasetId: string;
  format: DatasetExportFormat;
}): Promise<DatasetExportFile> {
  const datasetRecord = await loadOwnedDataset({ workspaceId, datasetId });

  const { error, data: rows } = await tryCatch(() => getDatasetRows({ datasetId }));

  if (error !== null || !rows) {
    logger.error('Failed to load dataset rows for export', error);
    throw new InternalServerErrorException('Failed to load dataset rows');
  }

  const { bytes, contentType } = await DATASET_EXPORT_WRITERS[format](
    toTabularExport(datasetRecord, rows),
  );

  return { bytes, contentType, filename: toDatasetExportFilename(datasetRecord.name, format) };
}

export async function updateDatasetForUser({
  workspaceId,
  datasetId,
  name,
  description,
  columns,
}: {
  workspaceId: string;
  datasetId: string;
  name?: string;
  description?: string | null;
  columns?: DatasetColumn[];
}): Promise<Dataset> {
  await loadOwnedDataset({ workspaceId, datasetId });

  const { error, data: updatedDataset } = await tryCatch(() =>
    updateDataset({ datasetId, workspaceId, name, description, columns }),
  );

  if (error !== null || !updatedDataset) {
    logger.error('Failed to update dataset', error);
    throw new BadRequestException(error?.message ?? 'Failed to update dataset');
  }

  return updatedDataset;
}

export async function deleteDataset({
  workspaceId,
  datasetId,
}: {
  workspaceId: string;
  datasetId: string;
}): Promise<void> {
  await loadOwnedDataset({ workspaceId, datasetId });

  const { error } = await tryCatch(() => deleteDatasetById({ datasetId, workspaceId }));

  if (error !== null) {
    logger.error('Failed to delete dataset', error);
    throw new InternalServerErrorException('Failed to delete dataset');
  }
}

/** Unpaginated: rows are bounded by MAX_ROWS_PER_DATASET. */
export async function listDatasetRows({
  workspaceId,
  datasetId,
}: {
  workspaceId: string;
  datasetId: string;
}): Promise<DatasetRow[]> {
  await loadOwnedDataset({ workspaceId, datasetId });

  const { error, data: rows } = await tryCatch(() => getDatasetRows({ datasetId }));

  if (error !== null || !rows) {
    logger.error('Failed to list dataset rows', error);
    throw new InternalServerErrorException('Failed to list dataset rows');
  }

  return rows;
}

/** Any workspace member may append rows. */
export async function createDatasetRowForUser({
  workspaceId,
  datasetId,
  data,
}: {
  workspaceId: string;
  datasetId: string;
  data: DatasetRow['data'];
}): Promise<DatasetRow> {
  await loadOwnedDataset({ workspaceId, datasetId });

  const { error, data: createdRow } = await tryCatch(() =>
    createDatasetRow({ datasetId, workspaceId, data }),
  );

  if (error !== null || !createdRow) {
    logger.error('Failed to create dataset row', error);
    throw new BadRequestException(error?.message ?? 'Failed to create dataset row');
  }

  return createdRow;
}

export async function updateDatasetRowForUser({
  workspaceId,
  datasetId,
  rowId,
  data,
}: {
  workspaceId: string;
  datasetId: string;
  rowId: string;
  data: DatasetRow['data'];
}): Promise<DatasetRow> {
  await loadOwnedDataset({ workspaceId, datasetId });

  const { error: rowError, data: existingRow } = await tryCatch(() =>
    getDatasetRowById({ datasetId, rowId }),
  );

  if (rowError !== null) {
    logger.error('Failed to load dataset row', rowError);
    throw new InternalServerErrorException('Failed to load dataset row');
  }

  if (!existingRow) {
    throw new NotFoundException('Dataset row not found');
  }

  const { error, data: updatedRow } = await tryCatch(() =>
    updateDatasetRow({ datasetId, rowId, workspaceId, data }),
  );

  if (error !== null || !updatedRow) {
    logger.error('Failed to update dataset row', error);
    throw new BadRequestException(error?.message ?? 'Failed to update dataset row');
  }

  return updatedRow;
}

/** Soft delete. */
export async function deleteDatasetRow({
  workspaceId,
  datasetId,
  rowId,
}: {
  workspaceId: string;
  datasetId: string;
  rowId: string;
}): Promise<void> {
  await loadOwnedDataset({ workspaceId, datasetId });

  const { error: rowError, data: existingRow } = await tryCatch(() =>
    getDatasetRowById({ datasetId, rowId }),
  );

  if (rowError !== null) {
    logger.error('Failed to load dataset row', rowError);
    throw new InternalServerErrorException('Failed to load dataset row');
  }

  if (!existingRow) {
    throw new NotFoundException('Dataset row not found');
  }

  const { error } = await tryCatch(() => softDeleteDatasetRow({ datasetId, rowId, workspaceId }));

  if (error !== null) {
    logger.error('Failed to delete dataset row', error);
    throw new InternalServerErrorException('Failed to delete dataset row');
  }
}

// The repo throws a plain Error, so match by message.
function isRowNotFoundError(error: Error): boolean {
  return error.message === 'Dataset row not found';
}

function isInvalidAfterRowIdError(error: Error): boolean {
  return error.message.includes('afterRowId does not belong to this dataset');
}

/** The server computes the sortOrder. */
export async function moveDatasetRowForUser({
  workspaceId,
  datasetId,
  rowId,
  afterRowId,
}: {
  workspaceId: string;
  datasetId: string;
  rowId: string;
  afterRowId?: string | null;
}): Promise<DatasetRow> {
  await loadOwnedDataset({ workspaceId, datasetId });

  const { error, data: movedRow } = await tryCatch(() =>
    moveDatasetRow({ datasetId, workspaceId, rowId, afterRowId }),
  );

  if (error !== null) {
    if (isRowNotFoundError(error)) {
      throw new NotFoundException('Dataset row not found');
    }
    if (isInvalidAfterRowIdError(error)) {
      throw new BadRequestException('afterRowId does not belong to this dataset');
    }

    logger.error('Failed to move dataset row', error);
    throw new InternalServerErrorException('Failed to move dataset row');
  }

  if (!movedRow) {
    throw new NotFoundException('Dataset row not found');
  }

  return movedRow;
}
