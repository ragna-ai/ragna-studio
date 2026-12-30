<script setup lang="ts">
import SidePanelSheet from '~/components/side-panel/SidePanelSheet.vue';

// Imports

interface Props {
  /** A modal panel closes on an overlay click. A non-modal one keeps the canvas usable. */
  modal: boolean;
}

// Props
defineProps<Props>();

// Refs
const open = defineModel<boolean>('open', { required: true });

// Clicks on these switch panels instead of closing this one first.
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
