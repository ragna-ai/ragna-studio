<script setup lang="ts">
import type { WorkflowNode } from '@repo/workflow';
import type { StatusTone } from '~/components/status/Status.vue';

// Imports

const SUMMARY_SEPARATOR = ' · ';

interface Props {
  nodes: readonly WorkflowNode[];
  statusTone: StatusTone;
  statusLabel: string;
  /** A Sheet covers the right of the canvas; the pill then fits in the part left of it. */
  panelOpen: boolean;
}

// Props
const props = defineProps<Props>();

// Composables
const { t } = useI18n();

// Computed
const summary = computed(() => {
  const stepCount = props.nodes.filter(
    (node) => node.type !== 'trigger',
  ).length;
  const conditionCount = props.nodes.filter(
    (node) => node.type === 'condition',
  ).length;
  const parts = [t('workflow.canvasSummary.steps', stepCount)];
  if (conditionCount > 0)
    parts.push(t('workflow.canvasSummary.conditions', conditionCount));
  return parts.join(SUMMARY_SEPARATOR);
});
</script>

<template>
  <div
    class="@container/pill pointer-events-none absolute top-5 left-6 z-10 flex"
    :class="panelOpen ? 'right-[calc(var(--spacing-sheet)+1.5rem)]' : 'right-6'"
  >
    <div
      class="pointer-events-auto flex h-6 min-w-0 items-center gap-1 rounded-md border bg-background px-2.5 text-caption"
    >
      <Status :tone="statusTone" :label="statusLabel" size="sm" />
      <span
        class="flex shrink-0 gap-1 font-medium whitespace-nowrap @max-[27rem]/pill:hidden"
      >
        <span aria-hidden="true">·</span>
        <span>{{ summary }}</span>
        <span aria-hidden="true">·</span>
      </span>
      <slot />
    </div>
  </div>
</template>
