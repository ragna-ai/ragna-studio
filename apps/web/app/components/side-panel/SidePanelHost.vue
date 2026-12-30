<script setup lang="ts">
import type { Component } from 'vue';
import {
  useSidePanelStore,
  type SidePanelView,
} from '~/stores/sidepanel.store';

// Keyed by SidePanelView, so a view without an entry is a type error.
interface SidePanelEntry {
  component: Component;
  routePrefix: string;
}

const views: Record<SidePanelView, SidePanelEntry> = {
  'chat-history': {
    component: defineAsyncComponent(
      () => import('~/features/chat/components/ChatHistoryPanel.vue'),
    ),
    routePrefix: '/chat',
  },
};

// Composables
const sidePanel = useSidePanelStore();
const route = useRoute();

// Computed
const activeEntry = computed<SidePanelEntry | null>(() =>
  sidePanel.view ? views[sidePanel.view] : null,
);

// Hooks
watch(
  () => route.path,
  (path) => {
    if (activeEntry.value && !path.startsWith(activeEntry.value.routePrefix)) {
      sidePanel.close();
    }
  },
  { immediate: true },
);
</script>

<template>
  <Transition name="side-panel">
    <div
      v-if="activeEntry"
      class="w-72 shrink-0 overflow-hidden border-r bg-surface-subtle"
    >
      <div class="h-full overflow-y-auto">
        <component :is="activeEntry.component" />
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.side-panel-enter-active,
.side-panel-leave-active {
  transition:
    width 0.3s ease,
    opacity 0.3s ease;
}

.side-panel-enter-from,
.side-panel-leave-to {
  width: 0;
  opacity: 0;
}
</style>
