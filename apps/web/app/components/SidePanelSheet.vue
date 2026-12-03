<script setup lang="ts">
import type { FocusOutsideEvent, PointerDownOutsideEvent } from 'reka-ui';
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
  /** Focus the first field on open. Workflow panels turn it off. */
  autoFocus?: boolean;
  /** A non-modal sheet closes on a click outside it. By default only a modal one does. */
  closeOnOutsideClick?: boolean;
  /** Clicks on elements matching this selector don't close the sheet, e.g. canvas nodes that open another panel. */
  keepOpenOnClickIn?: string;
}

// Props
const props = withDefaults(defineProps<SidePanelSheetProps>(), {
  size: 'default',
  modal: true,
  bodyClass: undefined,
  animated: true,
  autoFocus: true,
  closeOnOutsideClick: false,
  keepOpenOnClickIn: undefined,
});

// Refs
const open = defineModel<boolean>('open', { required: true });

// Functions
function skipAutoFocus(event: Event, shouldFocus: boolean) {
  if (!shouldFocus) {
    event.preventDefault();
  }
}

// A non-modal sheet leaves the page usable: by default a click outside doesn't close it.
function handleOutsideInteraction(
  event: PointerDownOutsideEvent | FocusOutsideEvent,
) {
  if (props.modal) {
    return;
  }
  const { originalEvent } = event.detail;
  // Focus moving into a popup of the panel (a select list, an expanded field) is no outside click.
  if (originalEvent.type === 'focusin') {
    event.preventDefault();
    return;
  }
  const target = originalEvent.target;
  const isKeptOpenByTarget =
    !!props.keepOpenOnClickIn &&
    target instanceof Element &&
    target.closest(props.keepOpenOnClickIn) !== null;
  if (!props.closeOnOutsideClick || isKeptOpenByTarget) {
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
      @interact-outside="handleOutsideInteraction"
      @open-auto-focus="skipAutoFocus($event, autoFocus)"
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
