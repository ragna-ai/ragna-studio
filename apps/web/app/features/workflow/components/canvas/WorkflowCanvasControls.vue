<script setup lang="ts">
import { Panel, useVueFlow } from '@vue-flow/core';

// Emits
const emit = defineEmits<{
  (e: 'fit-view'): void;
}>();

// Composables
const { zoomIn, zoomOut, viewport } = useVueFlow();
const { t } = useI18n();

// Computed
const zoomPercent = computed(() => Math.round(viewport.value.zoom * 100));
</script>

<template>
  <Panel position="bottom-left" class="m-6">
    <div
      class="flex h-9 items-center rounded-md border bg-background p-1 shadow-xs"
    >
      <Button
        variant="ghost"
        size="icon-sm"
        :aria-label="t('workflow.canvas.zoomOut')"
        @click="zoomOut()"
      >
        <Icon name="hugeicons:minus-sign" />
      </Button>
      <span
        class="w-12 text-center text-mono"
        role="status"
        :aria-label="t('workflow.canvas.zoomLevel')"
      >
        {{ zoomPercent }} %
      </span>
      <Button
        variant="ghost"
        size="icon-sm"
        :aria-label="t('workflow.canvas.zoomIn')"
        @click="zoomIn()"
      >
        <Icon name="hugeicons:plus-sign" />
      </Button>
      <Separator orientation="vertical" class="mx-1 h-5" />
      <Button
        variant="ghost"
        size="icon-sm"
        :aria-label="t('workflow.canvas.fitView')"
        @click="emit('fit-view')"
      >
        <Icon name="hugeicons:full-screen" />
      </Button>
    </div>
  </Panel>
</template>
