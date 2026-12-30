import { toEuropeanDate, toEuropeanDateTime } from './date-format';
import pdfMake from './pdfmake-instance';
import type { PdfContent, PdfDocumentDefinition } from './pdfmake-instance';
import type {
  ExportFile,
  TabularExport,
  TabularExportColumnType,
  TabularExportValue,
} from './types';

const PDF_CONTENT_TYPE = 'application/pdf';

// Keeps one huge cell from stretching the PDF over dozens of pages.
const PDF_CELL_MAX_CHARS = 500;

// More columns than this switch to landscape.
const LANDSCAPE_COLUMN_THRESHOLD = 6;

function formatPdfCell(value: TabularExportValue, columnType: TabularExportColumnType): string {
  if (value === null) {
    return '';
  }

  const text = columnType === 'date' ? toEuropeanDate(String(value)) : String(value);
  return text.length > PDF_CELL_MAX_CHARS ? `${text.slice(0, PDF_CELL_MAX_CHARS)}…` : text;
}

// `break-all` wraps long space-free runs, which would push later columns off the page.
function toHeaderCell(columnName: string) {
  return { text: columnName, bold: true, wordBreak: 'break-all' as const };
}

function toDataCell(value: TabularExportValue, columnType: TabularExportColumnType) {
  return { text: formatPdfCell(value, columnType), wordBreak: 'break-all' as const };
}

function toTableOrEmptyNote({ columns, rows }: TabularExport): PdfContent {
  if (columns.length === 0 || rows.length === 0) {
    return { text: 'This dataset has no rows.', italics: true, margin: [0, 8, 0, 0] };
  }

  return {
    table: {
      headerRows: 1,
      widths: columns.map(() => '*'),
      body: [
        columns.map((column) => toHeaderCell(column.name)),
        ...rows.map((row) =>
          row.map((value, index) => toDataCell(value, columns[index]?.type ?? 'text')),
        ),
      ],
    },
    layout: 'lightHorizontalLines',
  };
}

function toDatasetPdfDefinition(input: TabularExport): PdfDocumentDefinition {
  const exportDate = toEuropeanDateTime(new Date());

  return {
    pageOrientation: input.columns.length > LANDSCAPE_COLUMN_THRESHOLD ? 'landscape' : 'portrait',
    defaultStyle: { font: 'Roboto', fontSize: 9 },
    content: [
      { text: input.title, fontSize: 18, bold: true, marginBottom: 4 },
      { text: `Exported ${exportDate}`, fontSize: 10, color: 'gray', marginBottom: 12 },
      toTableOrEmptyNote(input),
    ],
  };
}

export async function toPdf(input: TabularExport): Promise<ExportFile> {
  const createdPdf = pdfMake.createPdf(toDatasetPdfDefinition(input));
  const bytes = await createdPdf.getBuffer();

  return { bytes, contentType: PDF_CONTENT_TYPE };
}
