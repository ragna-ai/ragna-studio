<script setup lang="ts">
import type { WorkflowNode } from '@repo/workflow';
import WorkflowTemplateField from '~/features/workflow/components/config/WorkflowTemplateField.vue';

// Imports

// Props
// The panel only renders this form when node.type === 'transform', so the
// narrowed node (and therefore its config) is guaranteed to be TransformConfig.
defineProps<{
  node: Extract<WorkflowNode, { type: 'transform' }>;
  previousStepName?: string;
}>();
</script>

<template>
  <WorkflowTemplateField
    v-model="node.data.config.template"
    :previous-step-name="previousStepName"
  />
</template>
