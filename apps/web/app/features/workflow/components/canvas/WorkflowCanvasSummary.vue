<script setup lang="ts">
import type { WorkflowNode } from '@repo/workflow';
import { Panel } from '~/components/ai-elements/panel';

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
  <Panel
    position="top-left"
    class="m-0 mt-5 ml-6 flex h-8 items-center rounded-md bg-background p-0 px-3 text-small"
  >
    {{ summary }}
  </Panel>
</template>
