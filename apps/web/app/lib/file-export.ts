/**
 * Shared plumbing for "export as file" features (dataset rows, documents):
 * build the same-shaped fallback filename and save a Blob or URL
 * via a temporary object URL. Kept feature-agnostic (no format unions here)
 * so both dataset and document exports can share it without a fake coupling
 * between their otherwise-unrelated format lists.
 */

export function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Mirrors the server's `<slug>-<yyyy-mm-dd>.<ext>` naming,
 * used when the response carries
 * no (or an unparsable) Content-Disposition header.
 */
export function buildExportFilename(title: string, extension: string): string {
  const today = new Date().toISOString().slice(0, 10);
  return `${slugify(title)}-${today}.${extension}`;
}

export function filenameFromContentDisposition(
  header: string | null,
): string | null {
  if (!header) {
    return null;
  }
  const match = /filename="?([^";]+)"?/.exec(header);
  return match?.[1] ?? null;
}

export function downloadBlob(blob: Blob, filename: string): void {
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(objectUrl);
}

const EXTENSION_BY_MIME_TYPE: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'video/mp4': 'mp4',
};

export interface DownloadFileOptions {
  baseName: string;
  fallbackExtension: string;
}

function extensionFromMimeType(mimeType: string): string | null {
  const essence = mimeType.split(';')[0]?.trim().toLowerCase() ?? '';
  return EXTENSION_BY_MIME_TYPE[essence] ?? null;
}

/**
 * Fetch a cross-origin media file and save it as `<baseName>.<ext>`, with the
 * extension taken from the blob's MIME type (else `fallbackExtension`).
 * Skips the HTTP cache because a copy cached by an `<img>`/`<video>` tag
 * carries no CORS headers.
 * Throws on an HTML response: a relative URL (unset MEDIA_URL) hits the SPA
 * fallback page, which would otherwise be saved as a broken file.
 */
export async function downloadFileFromUrl(
  url: string,
  { baseName, fallbackExtension }: DownloadFileOptions,
): Promise<void> {
  const blob = await $fetch<Blob>(url, {
    responseType: 'blob',
    cache: 'no-store',
  });
  if (blob.type.startsWith('text/html')) {
    throw new Error(`Expected a file but got an HTML page from ${url}`);
  }
  const extension = extensionFromMimeType(blob.type) ?? fallbackExtension;
  downloadBlob(blob, `${baseName}.${extension}`);
}
