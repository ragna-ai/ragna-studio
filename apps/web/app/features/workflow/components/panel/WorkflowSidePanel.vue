<script setup lang="ts">
import SidePanelSheet from '~/components/side-panel/SidePanelSheet.vue';

// Imports

interface Props {
  /** An overlay covers the editor and a click on it closes the panel. Without it the canvas stays usable. */
  modal: boolean;
}

// Props
defineProps<Props>();

// Refs
const open = defineModel<boolean>('open', { required: true });

// A click on a step or on a button that opens another panel switches panels, it doesn't close first.
const SWITCHES_PANEL_SELECTOR = '.vue-flow__node, [data-switches-panel]';
</script>

<template>
  <SidePanelSheet
    v-model:open="open"
    :modal="modal"
    :auto-focus="false"
    close-on-outside-click
    :keep-open-on-click-in="modal ? undefined : SWITCHES_PANEL_SELECTOR"
  >
    <slot />
  </SidePanelSheet>
</template>
