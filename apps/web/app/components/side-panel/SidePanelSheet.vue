<script setup lang="ts">
import type { FocusOutsideEvent, PointerDownOutsideEvent } from 'reka-ui';

// Imports

interface SidePanelSheetProps {
  size?: 'default' | 'lg';
  modal?: boolean;
  autoFocus?: boolean;
  /** By default only a modal sheet closes on an outside click. */
  closeOnOutsideClick?: boolean;
  keepOpenOnClickIn?: string;
}

// Props
const props = withDefaults(defineProps<SidePanelSheetProps>(), {
  size: 'default',
  modal: true,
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

function handleOutsideInteraction(
  event: PointerDownOutsideEvent | FocusOutsideEvent,
) {
  if (props.modal) {
    return;
  }
  const { originalEvent } = event.detail;
  // Focus moving into a popup of the panel is no outside click.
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
      class="gap-0 p-0"
      :aria-describedby="undefined"
      @interact-outside="handleOutsideInteraction"
      @open-auto-focus="skipAutoFocus($event, autoFocus)"
    >
      <slot />
    </SheetContent>
  </Sheet>
</template>
