import type { AutosaveStatus } from '~/composables/autosave/autosave-queue';

export type CategorySaveState = 'saving' | 'saved';

/** Undefined is a never-edited description. A failure shows in its own box, so it hides the shared state. */
export function categorySaveState(
  statuses: readonly (AutosaveStatus | undefined)[],
): CategorySaveState | undefined {
  if (statuses.includes('failed')) return undefined;
  if (statuses.includes('saving')) return 'saving';
  return statuses.includes('saved') ? 'saved' : undefined;
}
