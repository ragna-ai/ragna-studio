<script setup lang="ts">
import type { WorkflowNode } from '@repo/workflow';

// Imports

const SUMMARY_SEPARATOR = ' · ';

interface Props {
  nodes: readonly WorkflowNode[];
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
    class="absolute top-5 left-6 z-10 flex h-6 items-center rounded-md border bg-background px-2.5 text-caption font-medium"
  >
    {{ summary }}
  </div>
</template>
