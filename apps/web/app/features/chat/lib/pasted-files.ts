const HIDDEN_HTML = /<!--[\s\S]*?-->|<(head|style|script)\b[\s\S]*?<\/\1>/gi;
const HTML_TAG = /<[^>]*>/g;
const HTML_ENTITY = /&(nbsp|#160|#xa0);/gi;

/** Drops the files of a text paste: Office adds a picture of the copied text as a file. */
export function filesToAttachFromPaste(files: File[], html: string): File[] {
  return hasVisibleText(html) ? [] : files;
}

function hasVisibleText(html: string): boolean {
  const text = html
    .replace(HIDDEN_HTML, '')
    .replace(HTML_TAG, '')
    .replace(HTML_ENTITY, ' ');
  return text.trim() !== '';
}
