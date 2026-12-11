<script setup lang="ts">
import { useNetwork, useTimeoutFn } from '@vueuse/core';

interface ListTitleCellProps {
  title: string;
  /**
   * Makes the title a link stretched over the whole row (the row must be
   * `relative`), so the row has one real link for mouse and keyboard.
   */
  to?: string;
  description?: string;
  /** Called once the link was hovered or focused for `PREFETCH_DELAY_MS`. */
  prefetch?: () => void;
}

const PREFETCH_DELAY_MS = 100;

const props = defineProps<ListTitleCellProps>();

const { saveData } = useNetwork();

const { start: schedulePrefetch, stop: cancelPrefetch } = useTimeoutFn(
  () => {
    if (saveData.value) return;
    props.prefetch?.();
  },
  PREFETCH_DELAY_MS,
  { immediate: false },
);

function schedulePrefetchForMouse(event: PointerEvent) {
  if (event.pointerType === 'mouse') schedulePrefetch();
}
</script>

<template>
  <div class="flex min-w-0 items-center gap-3">
    <span v-if="$slots.lead" class="flex shrink-0">
      <slot name="lead" />
    </span>
    <div class="flex min-w-0 flex-col">
      <NuxtLinkLocale
        v-if="to"
        :to="to"
        class="truncate text-body after:absolute after:inset-0 focus-visible:underline focus-visible:outline-hidden focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset"
        @pointerenter="schedulePrefetchForMouse"
        @pointerleave="cancelPrefetch()"
        @focus="schedulePrefetch()"
        @blur="cancelPrefetch()"
      >
        {{ title }}
      </NuxtLinkLocale>
      <span v-else class="truncate text-body">{{ title }}</span>
      <span
        v-if="description"
        class="truncate text-small text-muted-foreground"
      >
        {{ description }}
      </span>
    </div>
  </div>
</template>
