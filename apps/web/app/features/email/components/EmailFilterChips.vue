<script setup lang="ts">
import { Badge } from '~/components/ui/badge';
import { Button } from '~/components/ui/button';
import { useDateTimeFormat } from '~/composables/useDateTimeFormat';
import { NO_QUICK_FILTERS } from '~/features/email/lib/threads/email-quick-filters';
import type { EmailQuickFilters } from '~/features/email/lib/threads/email-quick-filters';

interface FilterChip {
  label: string;
  /** What removing the chip changes. */
  removal: Partial<EmailQuickFilters>;
}

// Props
const props = defineProps<{ filters: EmailQuickFilters }>();

// Emits
const emit = defineEmits<{ change: [Partial<EmailQuickFilters>] }>();

// Composables
const { t } = useI18n();
const { formatShortDay } = useDateTimeFormat();

// Computed
const chips = computed(() => {
  const { unreadOnly, starredOnly, dateFrom, dateTo } = props.filters;
  const result: FilterChip[] = [];
  if (unreadOnly) {
    result.push({
      label: t('email.thread.filters.unread'),
      removal: { unreadOnly: false },
    });
  }
  if (starredOnly) {
    result.push({
      label: t('email.thread.filters.starred'),
      removal: { starredOnly: false },
    });
  }
  if (dateFrom) {
    result.push({
      label: t('email.thread.filters.fromDate', {
        date: formatShortDay(dateFrom),
      }),
      removal: { dateFrom: null },
    });
  }
  if (dateTo) {
    result.push({
      label: t('email.thread.filters.toDate', { date: formatShortDay(dateTo) }),
      removal: { dateTo: null },
    });
  }
  return result;
});
</script>

<template>
  <div class="flex min-h-10 shrink-0 items-center gap-2 border-b px-4 py-1.25">
    <ul class="flex min-w-0 flex-1 flex-wrap gap-1.5">
      <li v-for="chip in chips" :key="chip.label" class="flex">
        <Badge
          as="span"
          variant="secondary"
          class="gap-1 rounded-sm pr-1.25 pl-1.75 font-normal text-chip-foreground"
        >
          {{ chip.label }}
          <button
            type="button"
            class="flex rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            :aria-label="
              t('email.thread.filters.removeChip', { label: chip.label })
            "
            @click="emit('change', chip.removal)"
          >
            <Icon name="hugeicons:cancel-01" class="size-3 text-icon" />
          </button>
        </Badge>
      </li>
    </ul>
    <Button
      type="button"
      variant="ghost"
      size="sm"
      @click="emit('change', NO_QUICK_FILTERS)"
    >
      {{ t('common.clear') }}
    </Button>
  </div>
</template>
