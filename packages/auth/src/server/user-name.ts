import { USER_NAME_MAX_LENGTH } from '@repo/utils/field-schemas';

/** Shortened so a long provider name never fails a sign-up. */
export function shortenUserName(name: string): string {
  return (
    name
      .trim()
      .slice(0, USER_NAME_MAX_LENGTH)
      // Drops half a surrogate pair left at the cut.
      .replace(/[\uD800-\uDBFF]$/, '')
      .trimEnd()
  );
}
