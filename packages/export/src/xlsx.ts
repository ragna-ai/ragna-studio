import writeXlsxFile from 'write-excel-file/node';
import type { Row } from 'write-excel-file/node';
import { toEuropeanDate } from './date-format';
import type {
  ExportFile,
  TabularExport,
  TabularExportColumnType,
  TabularExportValue,
} from './types';

const XLSX_CONTENT_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const MAX_SHEET_NAME_LENGTH = 31;
// Excel forbids []/\:*? in sheet names.
const ILLEGAL_SHEET_NAME_CHARACTERS = /[[\]/\\:*?]/g;
const FALLBACK_SHEET_NAME = 'Sheet1';

function toSheetName(title: string): string {
  const sanitized = title
    .replace(ILLEGAL_SHEET_NAME_CHARACTERS, '')
    .trim()
    .slice(0, MAX_SHEET_NAME_LENGTH);

  return sanitized.length > 0 ? sanitized : FALLBACK_SHEET_NAME;
}

function toHeaderRow(columns: TabularExport['columns']): Row {
  return columns.map((column) => ({ value: column.name, fontWeight: 'bold' as const }));
}

function toDataCell(value: TabularExportValue, columnType: TabularExportColumnType) {
  if (value === null) {
    return null;
  }

  if (columnType === 'number') {
    return Number(value);
  }

  return columnType === 'date' ? toEuropeanDate(String(value)) : String(value);
}

function toDataRow(row: TabularExportValue[], columns: TabularExport['columns']): Row {
  return row.map((value, columnIndex) => toDataCell(value, columns[columnIndex]?.type ?? 'text'));
}

export async function toXlsx({ title, columns, rows }: TabularExport): Promise<ExportFile> {
  const sheetData: Row[] = [toHeaderRow(columns), ...rows.map((row) => toDataRow(row, columns))];

  const bytes = await writeXlsxFile(sheetData, { sheet: toSheetName(title) }).toBuffer();

  return { bytes, contentType: XLSX_CONTENT_TYPE };
}
