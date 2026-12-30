export type TabularExportColumnType = 'text' | 'number' | 'date' | 'select';

export interface TabularExportColumn {
  name: string;
  type: TabularExportColumnType;
}

export type TabularExportValue = string | number | null;

/** The writers only see tabular data, never a dataset. */
export interface TabularExport {
  title: string;
  columns: TabularExportColumn[];
  rows: TabularExportValue[][];
}

/** `markdown` is the document's canonical content. */
export interface DocumentExport {
  title: string;
  markdown: string;
}

export interface ExportFile {
  bytes: Uint8Array;
  contentType: string;
}
