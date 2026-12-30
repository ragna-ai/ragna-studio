import type { EmailThreadListFilters } from '~/features/email/types';

/** The API's limit for bulk trash. */
export const BULK_TRASH_MAX_SELECTION = 50;

export interface EmailThreadSelection {
  isSelected: (threadId: string) => boolean;
  toggle: (threadId: string) => void;
  selectAll: (threadIds: string[]) => void;
  clear: () => void;
  count: Readonly<Ref<number>>;
  isOverCap: Readonly<Ref<boolean>>;
  selectedIds: Readonly<Ref<string[]>>;
}

/** Cleared when filters change, so a selection never gets trashed from another view. */
export function useEmailThreadSelection(
  filters: MaybeRefOrGetter<EmailThreadListFilters>,
): EmailThreadSelection {
  const selected = reactive(new Set<string>());

  function isSelected(threadId: string): boolean {
    return selected.has(threadId);
  }

  function toggle(threadId: string): void {
    if (selected.has(threadId)) {
      selected.delete(threadId);
    } else {
      selected.add(threadId);
    }
  }

  function selectAll(threadIds: string[]): void {
    selected.clear();
    for (const threadId of threadIds) selected.add(threadId);
  }

  function clear(): void {
    selected.clear();
  }

  const count = computed(() => selected.size);
  const isOverCap = computed(() => count.value > BULK_TRASH_MAX_SELECTION);
  const selectedIds = computed(() => Array.from(selected));

  watch(() => toValue(filters), clear);

  return {
    isSelected,
    toggle,
    selectAll,
    clear,
    count,
    isOverCap,
    selectedIds,
  };
}
