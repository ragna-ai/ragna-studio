<script setup lang="ts">
import { Button } from '~/components/ui/button';
import { Checkbox } from '~/components/ui/checkbox';
import { DatePicker } from '~/components/ui/date-picker';
import { Label } from '~/components/ui/label';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '~/components/ui/popover';
import { Separator } from '~/components/ui/separator';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '~/components/ui/tooltip';
import { useDateTimeFormat } from '~/composables/useDateTimeFormat';
import {
  hasQuickFilters,
  NO_QUICK_FILTERS,
} from '~/features/email/lib/threads/email-quick-filters';
import type { EmailQuickFilters } from '~/features/email/lib/threads/email-quick-filters';

// Props
const props = defineProps<{
  filters: EmailQuickFilters;
  disabled: boolean;
}>();

// Emits
const emit = defineEmits<{ change: [Partial<EmailQuickFilters>] }>();

// Composables
const { t } = useI18n();
const { formatShortDay } = useDateTimeFormat();
</script>

<template>
  <TooltipProvider :delay-duration="300">
    <Tooltip ignore-non-keyboard-focus>
      <TooltipTrigger as-child>
        <span class="flex shrink-0">
          <Popover>
            <PopoverTrigger as-child>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                :disabled="props.disabled"
                :class="
                  hasQuickFilters(props.filters)
                    ? 'bg-selected text-foreground hover:bg-selected aria-expanded:bg-selected'
                    : 'text-icon'
                "
                :aria-label="t('email.thread.filters.button')"
              >
                <Icon name="hugeicons:filter-horizontal" class="size-4" />
              </Button>
            </PopoverTrigger>
            <PopoverContent
              class="flex flex-col gap-4 p-3.75"
              align="end"
              :side-offset="6"
              :aria-label="t('email.thread.filters.button')"
            >
              <fieldset class="flex flex-col gap-1">
                <legend class="mb-2 text-small font-medium">
                  {{ t('email.thread.filters.showOnly') }}
                </legend>
                <Label class="h-7 text-body font-normal">
                  <Checkbox
                    class="rounded-sm"
                    :model-value="props.filters.unreadOnly"
                    @update:model-value="
                      emit('change', { unreadOnly: $event === true })
                    "
                  >
                    <Icon name="hugeicons:tick-02" class="size-3" />
                  </Checkbox>
                  {{ t('email.thread.filters.unread') }}
                </Label>
                <Label class="h-7 text-body font-normal">
                  <Checkbox
                    class="rounded-sm"
                    :model-value="props.filters.starredOnly"
                    @update:model-value="
                      emit('change', { starredOnly: $event === true })
                    "
                  >
                    <Icon name="hugeicons:tick-02" class="size-3" />
                  </Checkbox>
                  {{ t('email.thread.filters.starred') }}
                </Label>
              </fieldset>
              <Separator />
              <fieldset>
                <legend class="mb-2 text-small font-medium">
                  {{ t('email.thread.filters.dateRange') }}
                </legend>
                <div class="flex gap-2">
                  <DatePicker
                    class="min-w-0 flex-1"
                    :model-value="props.filters.dateFrom"
                    :placeholder="t('email.thread.filters.dateFrom')"
                    :clear-label="t('email.thread.filters.clearDateFrom')"
                    :format-date="formatShortDay"
                    @update:model-value="emit('change', { dateFrom: $event })"
                  />
                  <DatePicker
                    class="min-w-0 flex-1"
                    :model-value="props.filters.dateTo"
                    :placeholder="t('email.thread.filters.dateTo')"
                    :clear-label="t('email.thread.filters.clearDateTo')"
                    :format-date="formatShortDay"
                    @update:model-value="emit('change', { dateTo: $event })"
                  />
                </div>
              </fieldset>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                class="-ml-2.5 self-start"
                @click="emit('change', NO_QUICK_FILTERS)"
              >
                {{ t('email.thread.filters.clear') }}
              </Button>
            </PopoverContent>
          </Popover>
        </span>
      </TooltipTrigger>
      <TooltipContent>{{ t('email.thread.filters.button') }}</TooltipContent>
    </Tooltip>
  </TooltipProvider>
</template>
