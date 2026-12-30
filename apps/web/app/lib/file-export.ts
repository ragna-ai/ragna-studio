export function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** Mirrors the server's naming, for responses without a usable Content-Disposition. */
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

/** Skips the HTTP cache: `<img>` copies carry no CORS headers. HTML means an unset MEDIA_URL. */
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
