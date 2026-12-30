import { toEuropeanDate } from './date-format';
import type {
  ExportFile,
  TabularExport,
  TabularExportColumnType,
  TabularExportValue,
} from './types';

const CSV_CONTENT_TYPE = 'text/csv; charset=utf-8';

// Built from a char code so no editor or formatter strips an invisible literal.
const UTF8_BOM = String.fromCharCode(0xfeff);

// RFC 4180: quote on separator, quote or line break.
const NEEDS_QUOTING = /["\r\n,]/;

function quoteCsvField(text: string): string {
  return NEEDS_QUOTING.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function formatCsvHeaderField(columnName: string): string {
  return quoteCsvField(columnName);
}

function formatCsvDataField(
  value: TabularExportValue,
  columnType: TabularExportColumnType,
): string {
  if (value === null) {
    return '';
  }

  const text = columnType === 'date' ? toEuropeanDate(String(value)) : String(value);
  return quoteCsvField(text);
}

/** RFC 4180 with CRLF. The UTF-8 BOM makes Excel read non-ASCII correctly. */
export async function toCsv({ columns, rows }: TabularExport): Promise<ExportFile> {
  const headerLine = columns.map((column) => formatCsvHeaderField(column.name)).join(',');
  const dataLines = rows.map((row) =>
    row.map((value, index) => formatCsvDataField(value, columns[index]?.type ?? 'text')).join(','),
  );

  const csvBody = `${[headerLine, ...dataLines].join('\r\n')}\r\n`;
  const bytes = new TextEncoder().encode(UTF8_BOM + csvBody);

  return { bytes, contentType: CSV_CONTENT_TYPE };
}
