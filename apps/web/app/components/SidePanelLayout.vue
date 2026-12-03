<script setup lang="ts">
import type { HTMLAttributes } from 'vue';
import { cn } from '~/lib/utils';

// Imports

interface SidePanelLayoutProps {
  /** The accessible name of the panel; also the visible title unless the `title` slot replaces it. */
  title: string;
  /** Replaces the default body padding, e.g. `p-3` for a list of cards. */
  bodyClass?: HTMLAttributes['class'];
}

// Props
withDefaults(defineProps<SidePanelLayoutProps>(), {
  bodyClass: undefined,
});
</script>

<template>
  <SheetHeader :class="{ 'border-b-0': $slots.tabs }">
    <slot name="header-start" />
    <div class="flex min-w-0 flex-1 flex-col">
      <SheetTitle :class="{ 'sr-only': $slots.title }">{{ title }}</SheetTitle>
      <slot name="title" />
      <p v-if="$slots.meta" class="truncate text-caption text-muted-foreground">
        <slot name="meta" />
      </p>
    </div>
    <template #actions>
      <slot name="header-end" />
    </template>
  </SheetHeader>
  <slot name="tabs" />
  <div
    :class="
      cn(
        'flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto p-6 *:shrink-0',
        bodyClass,
      )
    "
  >
    <slot />
  </div>
  <SheetFooter v-if="$slots.footer">
    <slot name="footer" />
  </SheetFooter>
</template>
