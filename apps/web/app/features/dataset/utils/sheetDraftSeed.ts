import type { DatasetColumnType } from '~/features/dataset/types';

export function seedDraftFor(
  columnType: DatasetColumnType,
  typedText: string,
): string | undefined {
  if (columnType === 'text') {
    return typedText || undefined;
  }
  if (columnType === 'number') {
    return typedText.replace(/[^\d.-]/g, '') || undefined;
  }
  return undefined;
}
