import type {
  Dataset,
  DatasetColumn,
  DatasetOrigin,
  DatasetRow,
  DatasetRowData,
  DatasetRowWriter,
  DatasetWithRowCount,
} from '@repo/database';
import type { DatasetListMeta } from '../services/dataset.service';

interface DatasetDto {
  id: string;
  userId: string | null;
  workspaceId: string;
  name: string;
  description: string | null;
  origin: DatasetOrigin;
  columns: DatasetColumn[];
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
}

interface DatasetWithRowCountDto extends DatasetDto {
  rowCount: number;
}

interface DatasetRowDto {
  id: string;
  datasetId: string;
  data: DatasetRowData;
  sortOrder: string;
  writtenBy: DatasetRowWriter;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
}

function toDatasetDto(dataset: Dataset): DatasetDto {
  return {
    id: dataset.id,
    userId: dataset.userId,
    workspaceId: dataset.workspaceId,
    name: dataset.name,
    description: dataset.description,
    origin: dataset.origin,
    columns: dataset.columns,
    createdAt: dataset.createdAt,
    updatedAt: dataset.updatedAt,
    deletedAt: dataset.deletedAt,
  };
}

function toDatasetWithRowCountDto(dataset: DatasetWithRowCount): DatasetWithRowCountDto {
  return { ...toDatasetDto(dataset), rowCount: dataset.rowCount };
}

function toDatasetRowDto(row: DatasetRow): DatasetRowDto {
  return {
    id: row.id,
    datasetId: row.datasetId,
    data: row.data,
    sortOrder: row.sortOrder,
    writtenBy: row.writtenBy,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    deletedAt: row.deletedAt,
  };
}

interface DatasetPage {
  datasets: DatasetWithRowCount[];
  meta: DatasetListMeta;
}

export interface DatasetResponse {
  dataset: DatasetDto;
}

export interface DatasetListResponse {
  datasets: DatasetWithRowCountDto[];
  meta: DatasetListMeta;
}

export interface DatasetRowResponse {
  row: DatasetRowDto;
}

export interface DatasetRowListResponse {
  rows: DatasetRowDto[];
}

export function toDatasetResponse(dataset: Dataset): DatasetResponse {
  return { dataset: toDatasetDto(dataset) };
}

export function toDatasetListResponse({ datasets, meta }: DatasetPage): DatasetListResponse {
  return {
    datasets: datasets.map(toDatasetWithRowCountDto),
    meta: { totalCount: meta.totalCount },
  };
}

export function toDatasetRowResponse(row: DatasetRow): DatasetRowResponse {
  return { row: toDatasetRowDto(row) };
}

export function toDatasetRowListResponse(rows: DatasetRow[]): DatasetRowListResponse {
  return { rows: rows.map(toDatasetRowDto) };
}
