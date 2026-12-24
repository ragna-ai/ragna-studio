const KILOBYTE = 1024;
const MEGABYTE = 1024 * 1024;

/** 'up' is for a total that is over a limit, so it never reads as the limit itself. */
export type FileSizeRounding = 'nearest' | 'up';

export function formatFileSize(
  bytes: number,
  locale: string,
  rounding: FileSizeRounding = 'nearest',
): string {
  if (bytes < KILOBYTE) return `${bytes} B`;
  if (bytes < MEGABYTE) return `${(bytes / KILOBYTE).toFixed(0)} KB`;

  const megabytes = bytes / MEGABYTE;
  const shown = rounding === 'up' ? Math.ceil(megabytes * 10) / 10 : megabytes;
  const formatted = new Intl.NumberFormat(locale, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
    useGrouping: false,
  }).format(shown);
  return `${formatted} MB`;
}
