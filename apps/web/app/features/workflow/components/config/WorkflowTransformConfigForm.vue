<script setup lang="ts">
import type { InputSource } from '~/features/workflow/lib/step-neighbours';
import type { WorkflowNode } from '@repo/workflow';
import WorkflowTemplateField from '~/features/workflow/components/config/WorkflowTemplateField.vue';

// Imports

// Props
defineProps<{
  node: Extract<WorkflowNode, { type: 'transform' }>;
  inputSource: InputSource;
}>();
</script>

<template>
  <WorkflowTemplateField
    v-model="node.data.config.template"
    :input-source="inputSource"
  />
</template>
