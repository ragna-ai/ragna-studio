<script setup lang="ts">
import type { WorkflowRunStatus, WorkflowRunTrigger } from '@repo/workflow';
import { useIntervalFn } from '@vueuse/core';
import WorkflowRunStatusBadge from '~/features/workflow/components/WorkflowRunStatusBadge.vue';
import { formatRunDuration } from '~/features/workflow/lib/format-run-duration';

// Imports

const SUMMARY_SEPARATOR = ' · ';
const CLOCK_INTERVAL_MS = 1000;

interface Props {
  status: WorkflowRunStatus;
  triggeredBy: WorkflowRunTrigger;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

// Props
const props = defineProps<Props>();

// Composables
const { t } = useI18n();
const { formatShortDateTime } = useDateTimeFormat();
const isRunning = computed(() => props.status === 'running');
const now = ref(Date.now());
useIntervalFn(() => {
  now.value = Date.now();
}, CLOCK_INTERVAL_MS);

// Computed
const duration = computed(() => {
  if (!props.startedAt) return null;
  const end = props.finishedAt
    ? new Date(props.finishedAt).getTime()
    : now.value;
  return formatRunDuration(end - new Date(props.startedAt).getTime());
});
const durationText = computed(() => {
  if (!duration.value) return null;
  return isRunning.value
    ? t('workflow.run.runningFor', { duration: duration.value })
    : duration.value;
});
const summary = computed(() =>
  [
    t(`workflow.runs.trigger.${props.triggeredBy}`),
    formatShortDateTime(props.createdAt),
    durationText.value,
  ]
    .filter(Boolean)
    .join(SUMMARY_SEPARATOR),
);
</script>

<template>
  <div
    class="absolute top-5 left-6 z-10 flex h-7.5 items-center gap-2 rounded-md border bg-background pr-3 pl-1.5"
  >
    <WorkflowRunStatusBadge :status="status" size="sm" />
    <span class="text-small text-muted-foreground">{{ summary }}</span>
  </div>
</template>
