import { toEuropeanDate } from './date-format';
import type {
  ExportFile,
  TabularExport,
  TabularExportColumnType,
  TabularExportValue,
} from './types';

const MARKDOWN_CONTENT_TYPE = 'text/markdown; charset=utf-8';

// Backslashes go first, so a cell's own `\` can't undo the escaped `\|`.
function escapeMarkdownCell(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/\|/g, '\\|')
    .replace(/\r\n|\r|\n/g, '<br>');
}

function formatMarkdownDataCell(
  value: TabularExportValue,
  columnType: TabularExportColumnType,
): string {
  if (value === null) {
    return '';
  }

  const text = columnType === 'date' ? toEuropeanDate(String(value)) : String(value);
  return escapeMarkdownCell(text);
}

function toMarkdownRow(cells: string[]): string {
  return `| ${cells.join(' | ')} |`;
}

export async function toMarkdown({ title, columns, rows }: TabularExport): Promise<ExportFile> {
  const lines = [
    `# ${title}`,
    '',
    toMarkdownRow(columns.map((column) => escapeMarkdownCell(column.name))),
    toMarkdownRow(columns.map(() => '---')),
    ...rows.map((row) =>
      toMarkdownRow(
        row.map((value, index) => formatMarkdownDataCell(value, columns[index]?.type ?? 'text')),
      ),
    ),
  ];

  const bytes = new TextEncoder().encode(`${lines.join('\n')}\n`);

  return { bytes, contentType: MARKDOWN_CONTENT_TYPE };
}
