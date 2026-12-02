<script setup lang="ts">
import WorkflowSidePanel from '~/features/workflow/components/panel/WorkflowSidePanel.vue';
import WorkflowRunStatusBadge from '~/features/workflow/components/WorkflowRunStatusBadge.vue';
import { useGetWorkflowRuns } from '~/features/workflow/composables/useWorkflowApi';
import { formatDurationMs } from '~/features/workflow/lib/format-trace';
import type { WorkflowRunListItem } from '~/features/workflow/types';

// Imports

interface Props {
  open: boolean;
  animated: boolean;
  workflowId: string;
  name: string;
}

// Props
const props = defineProps<Props>();

// Emits
const emit = defineEmits<{ (e: 'close'): void }>();

// Composables
const { data, isLoading, isError } = useGetWorkflowRuns(() => props.workflowId);
const { formatDateTime } = useDateTimeFormat();
const { t } = useI18n();

// Computed
const runs = computed(() => data.value?.runs ?? []);

// Functions
function describeRun(run: WorkflowRunListItem): string {
  const trigger = t(`workflow.runs.trigger.${run.triggeredBy}`);
  if (!run.startedAt || !run.finishedAt) {
    return trigger;
  }
  const durationMs =
    new Date(run.finishedAt).getTime() - new Date(run.startedAt).getTime();
  return `${trigger} · ${formatDurationMs(durationMs)}`;
}
</script>

<template>
  <WorkflowSidePanel
    :modal="true"
    :open="open"
    :animated="animated"
    :title="t('workflow.runs.title')"
    body-class="gap-0 p-3"
    @update:open="(isOpen) => !isOpen && emit('close')"
  >
    <template #meta>
      {{ t('workflow.runs.meta', { name, count: runs.length }, runs.length) }}
    </template>

    <template v-if="isLoading">
      <Skeleton v-for="index in 3" :key="index" class="h-16 w-full" />
    </template>
    <p v-else-if="isError" class="p-3 text-small text-muted-foreground">
      {{ t('workflow.runs.loadFailed') }}
    </p>
    <div v-else-if="runs.length === 0" class="flex flex-col gap-1 p-3">
      <p class="text-small font-medium">{{ t('workflow.runs.empty.title') }}</p>
      <p class="text-small text-muted-foreground">
        {{ t('workflow.runs.empty.description') }}
      </p>
    </div>
    <template v-else>
      <template v-for="(run, index) in runs" :key="run.id">
        <Separator v-if="index > 0" class="my-0.5" />
        <NuxtLinkLocale
          :to="`/workflow/${workflowId}/run/${run.id}`"
          class="flex flex-col gap-1 rounded-md p-3 hover:bg-surface-subtle"
        >
          <span class="flex items-center gap-2">
            <span class="text-small">{{ formatDateTime(run.createdAt) }}</span>
            <span class="flex-1 truncate text-small text-muted-foreground">
              {{ describeRun(run) }}
            </span>
            <WorkflowRunStatusBadge :status="run.status" />
            <Icon
              name="hugeicons:arrow-right-01"
              class="size-4 shrink-0 text-icon"
            />
          </span>
          <span
            v-if="run.input"
            class="truncate text-small text-muted-foreground"
          >
            {{ run.input }}
          </span>
          <span
            v-if="run.status === 'failed' && run.error"
            class="line-clamp-2 text-small text-status-danger-fg"
          >
            {{ run.error }}
          </span>
        </NuxtLinkLocale>
      </template>
    </template>
  </WorkflowSidePanel>
</template>
