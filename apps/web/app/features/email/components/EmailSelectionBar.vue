<script setup lang="ts">
import { Button } from '~/components/ui/button';
import { Checkbox } from '~/components/ui/checkbox';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '~/components/ui/tooltip';
import { useCloseActiveThread } from '~/features/email/composables/useCloseActiveThread';
import { BULK_TRASH_MAX_SELECTION } from '~/features/email/composables/useEmailThreadSelection';
import { useBulkTrashThreads } from '~/features/email/composables/useEmailThreadApi';
import type { EmailThreadListFilters } from '~/features/email/types';

// Props
const props = defineProps<{
  selectedIds: string[];
  /** The threads "select all" covers. */
  loadedIds: string[];
  isOverCap: boolean;
  activeThreadId: string | null;
  filters: EmailThreadListFilters;
}>();

// Emits
const emit = defineEmits<{
  selectAll: [];
  clear: [];
}>();

// Composables
const { t } = useI18n();
const { confirm } = useConfirmDialog();
const { mutate: bulkTrashThreads, isPending: isTrashing } = useBulkTrashThreads(
  () => props.filters,
);
const closeIfActive = useCloseActiveThread(() => props.activeThreadId);

// Computed
const isAllSelected = computed(() => {
  const selected = new Set(props.selectedIds);
  return props.loadedIds.every((id) => selected.has(id));
});
const selectAllLabel = computed(() =>
  isAllSelected.value
    ? t('email.thread.selection.deselectAll')
    : t('email.thread.selection.selectAllLoaded'),
);

// Functions
function toggleSelectAll() {
  if (isAllSelected.value) {
    emit('clear');
    return;
  }
  emit('selectAll');
}

async function handleBulkTrash() {
  const threadIds = props.selectedIds;
  const count = threadIds.length;
  const confirmed = await confirm({
    title: t('email.thread.selection.confirmTitle', count),
    message: t('email.thread.selection.confirmMessage'),
    confirmLabel: t('email.thread.selection.trash'),
    cancelLabel: t('common.cancel'),
    variant: 'destructive',
  });
  if (!confirmed) return;

  for (const threadId of threadIds) closeIfActive(threadId);
  bulkTrashThreads({ threadIds }, { onSuccess: () => emit('clear') });
}
</script>

<template>
  <div
    role="region"
    :aria-label="t('email.thread.selection.label')"
    class="flex h-topbar shrink-0 items-center border-b pr-4 pl-2"
  >
    <Checkbox
      :model-value="isAllSelected ? true : 'indeterminate'"
      :aria-label="selectAllLabel"
      class="rounded-sm data-[state=indeterminate]:border-primary data-[state=indeterminate]:bg-primary data-[state=indeterminate]:text-primary-foreground"
      @update:model-value="toggleSelectAll"
    >
      <Icon
        :name="isAllSelected ? 'hugeicons:tick-02' : 'hugeicons:minus-sign'"
        class="size-3"
      />
    </Checkbox>
    <p class="ml-4 truncate text-body font-medium" aria-live="polite">
      {{
        t('email.thread.selection.count', { count: props.selectedIds.length })
      }}
    </p>
    <div class="ml-auto flex shrink-0 gap-1">
      <TooltipProvider :delay-duration="300">
        <Tooltip :disabled="!props.isOverCap">
          <TooltipTrigger as-child>
            <!-- A disabled button gets no pointer events, so the span takes them. -->
            <span
              class="rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
              :tabindex="props.isOverCap ? 0 : undefined"
            >
              <Button
                type="button"
                variant="outline"
                size="sm"
                leading-icon="hugeicons:delete-02"
                :disabled="props.isOverCap || isTrashing"
                @click="handleBulkTrash"
              >
                {{ t('email.thread.selection.trash') }}
              </Button>
            </span>
          </TooltipTrigger>
          <TooltipContent side="bottom" align="end">
            {{
              t('email.thread.selection.overCapHint', {
                max: BULK_TRASH_MAX_SELECTION,
              })
            }}
          </TooltipContent>
        </Tooltip>
        <Tooltip ignore-non-keyboard-focus>
          <TooltipTrigger as-child>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              class="text-icon"
              :aria-label="t('email.thread.selection.clear')"
              @click="emit('clear')"
            >
              <Icon name="hugeicons:cancel-01" class="size-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">
            {{ t('email.thread.selection.clear') }}
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>
    </div>
  </div>
</template>
