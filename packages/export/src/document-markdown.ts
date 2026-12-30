import type { DocumentExport, ExportFile } from './types';

const MARKDOWN_CONTENT_TYPE = 'text/markdown; charset=utf-8';

export async function toDocumentMarkdown({ title, markdown }: DocumentExport): Promise<ExportFile> {
  const bytes = new TextEncoder().encode(`# ${title}\n\n${markdown}`);

  return { bytes, contentType: MARKDOWN_CONTENT_TYPE };
}
