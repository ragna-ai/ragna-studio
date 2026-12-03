<script setup lang="ts">
import WorkflowSidePanel from '~/features/workflow/components/panel/WorkflowSidePanel.vue';
import WorkflowRunStatusBadge from '~/features/workflow/components/WorkflowRunStatusBadge.vue';
import { useGetWorkflowRuns } from '~/features/workflow/composables/useWorkflowApi';
import { formatRunDuration } from '~/features/workflow/lib/format-run-duration';
import { describeRunError } from '~/features/workflow/lib/run-error-words';
import type { WorkflowRunListItem } from '~/features/workflow/types';
import { cn } from '~/lib/utils';

// Imports

interface Props {
  open: boolean;
  animated: boolean;
  workflowId: string;
  name: string;
  /** Without the overlay the canvas stays usable, as in the run view. */
  modal?: boolean;
  /** The run the page shows; its row is highlighted. */
  currentRunId?: string;
}

// Props
const props = withDefaults(defineProps<Props>(), {
  modal: true,
  currentRunId: undefined,
});

// Emits
const emit = defineEmits<{ (e: 'close'): void }>();

// Composables
const { data, isLoading, isError } = useGetWorkflowRuns(() => props.workflowId);
const { formatShortDateTime } = useDateTimeFormat();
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
  return `${trigger} · ${formatRunDuration(durationMs)}`;
}

/** The run's error in words; an error we can't explain shows its raw message. */
function describeFailure(error: string): string {
  const words = describeRunError(error);
  return words.descriptionKey
    ? t(words.titleKey)
    : (words.rawMessage ?? t(words.titleKey));
}
</script>

<template>
  <WorkflowSidePanel
    :modal="modal"
    :open="open"
    :animated="animated"
    :title="t('workflow.runs.title')"
    body-class="gap-0 px-3 py-6"
    @update:open="(isOpen) => !isOpen && emit('close')"
  >
    <template #meta>
      {{
        runs.length === 0
          ? name
          : t('workflow.runs.meta', { name, count: runs.length }, runs.length)
      }}
    </template>

    <template v-if="isLoading">
      <Skeleton v-for="index in 3" :key="index" class="h-16 w-full" />
    </template>
    <p v-else-if="isError" class="p-3 text-small text-muted-foreground">
      {{ t('workflow.runs.loadFailed') }}
    </p>
    <div v-else-if="runs.length === 0" class="flex flex-col gap-1 px-3">
      <p class="text-small font-medium">{{ t('workflow.runs.empty.title') }}</p>
      <p class="text-small text-muted-foreground">
        {{ t('workflow.runs.empty.description') }}
      </p>
    </div>
    <template v-else>
      <template v-for="(run, index) in runs" :key="run.id">
        <Separator v-if="index > 0" />
        <NuxtLinkLocale
          :to="`/workflow/${workflowId}/run/${run.id}`"
          :aria-current="run.id === currentRunId ? 'page' : undefined"
          :class="
            cn(
              'flex flex-col gap-0.5 rounded-md p-3 hover:bg-surface-subtle',
              run.id === currentRunId && 'bg-surface-subtle',
            )
          "
        >
          <span class="flex items-center gap-2">
            <span
              :class="
                cn('text-small', run.id === currentRunId && 'font-medium')
              "
              >{{ formatShortDateTime(run.createdAt) }}</span
            >
            <span class="flex-1 truncate text-small text-muted-foreground">
              {{ describeRun(run) }}
            </span>
            <WorkflowRunStatusBadge :status="run.status" size="sm" />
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
            {{ describeFailure(run.error) }}
          </span>
        </NuxtLinkLocale>
      </template>
    </template>
  </WorkflowSidePanel>
</template>
