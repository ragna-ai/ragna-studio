<script setup lang="ts">
import { Handle, Position } from '@vue-flow/core';
import WorkflowAddStepButton from '~/features/workflow/components/canvas/WorkflowAddStepButton.vue';
import type {
  AddStepPayload,
  CanvasEndSlotData,
} from '~/features/workflow/components/canvas/canvas-types';

// Imports

interface Props {
  data: CanvasEndSlotData;
}

// Props
defineProps<Props>();

// Emits
const emit = defineEmits<{
  (e: 'add-step', payload: AddStepPayload): void;
}>();
</script>

<template>
  <div class="relative flex h-10 w-6 flex-col items-center">
    <Handle
      type="target"
      :position="Position.Top"
      :connectable="false"
      class="pointer-events-none opacity-0"
    />
    <span
      class="absolute inset-x-0 top-0 bottom-1 mx-auto w-px bg-border-strong"
      aria-hidden="true"
    />
    <div class="relative flex h-6 items-center">
      <WorkflowAddStepButton
        v-if="data.insertTarget"
        :target="data.insertTarget"
        @add-step="emit('add-step', $event)"
      />
    </div>
    <span
      class="relative mt-auto size-2 rounded-full bg-border-strong"
      aria-hidden="true"
    />
  </div>
</template>
