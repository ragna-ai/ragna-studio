import { USER_NAME_MAX_LENGTH } from '@repo/utils/field-schemas';

/** A provider name over the limit is shortened, so it never fails a sign-up. */
export function shortenUserName(name: string): string {
  return (
    name
      .trim()
      .slice(0, USER_NAME_MAX_LENGTH)
      // Drops the first half of a two-unit character left at the cut.
      .replace(/[\uD800-\uDBFF]$/, '')
      .trimEnd()
  );
}
