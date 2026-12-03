<script setup lang="ts">
import type { WorkflowRunStatus, WorkflowStepStatus } from '@repo/workflow';
import type { BadgeVariants } from '~/components/ui/badge';

// Imports

type Status = WorkflowRunStatus | WorkflowStepStatus;

// Props
const props = defineProps<{
  status: Status;
  size?: BadgeVariants['size'];
}>();

const variantByStatus: Record<Status, BadgeVariants['variant']> = {
  pending: 'neutral',
  running: 'agent',
  suspended: 'neutral',
  completed: 'success',
  failed: 'danger',
  cancelled: 'secondary',
  skipped: 'neutral',
};

// Composables
const { t } = useI18n();

// Computed
const variant = computed(() => variantByStatus[props.status]);
const isRunning = computed(() => props.status === 'running');
const hasDot = computed(
  () => props.status === 'completed' || props.status === 'failed',
);
const label = computed(() => t(`workflow.status.${props.status}`));
</script>

<template>
  <Badge :variant="variant" :size="size" :dot="hasDot" :loading="isRunning">{{
    label
  }}</Badge>
</template>
