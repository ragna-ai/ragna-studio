export const CATEGORY_NAME_MAX_LENGTH = 100;

export type CategoryNameProblem = 'empty' | 'duplicate';

export function findCategoryNameProblem(
  name: string,
  otherNames: readonly string[],
): CategoryNameProblem | null {
  const wanted = name.trim().toLowerCase();
  if (wanted === '') return 'empty';

  const isUsed = otherNames.some(
    (other) => other.trim().toLowerCase() === wanted,
  );
  return isUsed ? 'duplicate' : null;
}
