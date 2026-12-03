<script setup lang="ts">
import type { HTMLAttributes } from 'vue';
import { cn } from '~/lib/utils';

// Imports

interface SidePanelSheetProps {
  /** The accessible name of the panel; also the visible title unless the `title` slot replaces it. */
  title: string;
  size?: 'default' | 'lg';
  modal?: boolean;
  /** Replaces the default body padding, e.g. `p-3` for a list of cards. */
  bodyClass?: HTMLAttributes['class'];
  /** Off while the content swaps for another panel: no slide out and back in. */
  animated?: boolean;
}

// Props
withDefaults(defineProps<SidePanelSheetProps>(), {
  size: 'default',
  modal: true,
  bodyClass: undefined,
  animated: true,
});

// Refs
const open = defineModel<boolean>('open', { required: true });

// Functions
// A non-modal sheet leaves the page usable: a click outside must not close it.
function keepOpenOnOutsideInteraction(event: Event, isModal: boolean) {
  if (!isModal) {
    event.preventDefault();
  }
}
</script>

<template>
  <Sheet v-model:open="open" :modal="modal">
    <SheetContent
      side="right"
      :size="size"
      :class="
        cn(
          'gap-0 p-0',
          !animated &&
            'data-[state=closed]:animate-none data-[state=open]:animate-none',
        )
      "
      :aria-describedby="undefined"
      @interact-outside="keepOpenOnOutsideInteraction($event, modal)"
    >
      <SheetHeader :class="{ 'border-b-0': $slots.tabs }">
        <slot name="header-start" />
        <div class="flex min-w-0 flex-1 flex-col">
          <SheetTitle :class="{ 'sr-only': $slots.title }">{{
            title
          }}</SheetTitle>
          <slot name="title" />
          <p
            v-if="$slots.meta"
            class="truncate text-caption text-muted-foreground"
          >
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
    </SheetContent>
  </Sheet>
</template>
