<script setup lang="ts">
import { NuxtLinkLocale } from '#components';
import {
  getNextCronOccurrences,
  isExecutionEquivalent,
  type WorkflowNode,
} from '@repo/workflow';
import Status from '~/components/status/Status.vue';
import { useGetAllAgents } from '~/features/agent/composables/useAgentApi';
import WorkflowRunDialog from '~/features/workflow/components/WorkflowRunDialog.vue';
import WorkflowRunStatusBadge from '~/features/workflow/components/WorkflowRunStatusBadge.vue';
import WorkflowSidePanel from '~/features/workflow/components/panel/WorkflowSidePanel.vue';
import WorkflowStepMark from '~/features/workflow/components/panel/WorkflowStepMark.vue';
import {
  useGetWorkflow,
  useGetWorkflowRun,
  useGetWorkflowRuns,
  usePublishWorkflow,
} from '~/features/workflow/composables/useWorkflowApi';
import { formatRunDuration } from '~/features/workflow/lib/format-run-duration';
import { describeRunError } from '~/features/workflow/lib/run-error-words';
import { orderNodesByLayout } from '~/features/workflow/lib/run-step-order';
import { describeTrigger } from '~/features/workflow/lib/trigger-words';
import type {
  WorkflowListItem,
  WorkflowRunListItem,
} from '~/features/workflow/types';
import { NODE_TYPE_LABEL_KEYS } from '~/features/workflow/types/node-data';

// Imports

const RECENT_RUN_COUNT = 3;

interface Props {
  workflow: WorkflowListItem;
  open: boolean;
  /** False while another panel takes this one's place. */
  animated: boolean;
}

// Props
const props = defineProps<Props>();

// Emits
const emit = defineEmits<{
  (e: 'delete'): void;
  (e: 'close'): void;
}>();

// Refs
const isRunDialogOpen = ref(false);

// Composables
const { t } = useI18n();
const formatLocale = useFormatLocale();
const { formatShortDateTime } = useDateTimeFormat();
const { data: agentsData } = useGetAllAgents();
// The list row has no draft definition; the full workflow comes from its own query.
const { data: fullWorkflowData } = useGetWorkflow(() => props.workflow.id);
const { data: runsData } = useGetWorkflowRuns(() => props.workflow.id);
const { mutateAsync: publishWorkflow } = usePublishWorkflow();

// Computed
const workflowPath = computed(() => `/workflow/${props.workflow.id}`);
const isPublished = computed(() => props.workflow.publishedDefinition !== null);
const fullWorkflow = computed(() => fullWorkflowData.value?.workflow);
// What runs is the published definition; a draft shows what it will do once published.
const shownDefinition = computed(
  () => props.workflow.publishedDefinition ?? fullWorkflow.value?.definition,
);
const hasUnpublishedChanges = computed(
  () =>
    !!fullWorkflow.value &&
    !isExecutionEquivalent(
      fullWorkflow.value.definition,
      fullWorkflow.value.publishedDefinition,
    ),
);

const triggerNode = computed(() =>
  shownDefinition.value?.nodes.find((node) => node.type === 'trigger'),
);
const triggerConfig = computed(() => {
  const config = triggerNode.value?.data.config;
  return config && 'kind' in config ? config : undefined;
});
const triggerLabel = computed(() =>
  triggerConfig.value
    ? describeTrigger(triggerConfig.value, t, formatLocale.value)
    : '–',
);
const triggerIcon = computed(() =>
  triggerConfig.value?.kind === 'schedule'
    ? 'hugeicons:clock-01'
    : 'hugeicons:play',
);

const nextRun = computed(() => {
  const { scheduleCron, scheduleTimezone, schedulePaused } = props.workflow;
  if (schedulePaused) return t('workflow.detail.nextRunPaused');
  if (!scheduleCron || !scheduleTimezone) return '–';
  try {
    const [next] = getNextCronOccurrences(scheduleCron, scheduleTimezone, 1);
    return next ? formatShortDateTime(next) : '–';
  } catch {
    return '–';
  }
});
const changedDate = computed(() => {
  const date = new Date(props.workflow.updatedAt);
  const isCurrentYear = date.getFullYear() === new Date().getFullYear();
  return new Intl.DateTimeFormat(formatLocale.value, {
    day: 'numeric',
    month: 'short',
    year: isCurrentYear ? undefined : 'numeric',
  }).format(date);
});

const runs = computed(() => runsData.value?.runs ?? []);
const recentRuns = computed(() => runs.value.slice(0, RECENT_RUN_COUNT));
const latestRunId = computed(() => runs.value[0]?.id ?? '');
const { data: latestRunData } = useGetWorkflowRun(
  () => props.workflow.id,
  latestRunId,
);
const failedNodeIds = computed(
  () =>
    new Set(
      latestRunData.value?.run.steps
        .filter((step) => step.status === 'failed')
        .map((step) => step.nodeId),
    ),
);

const steps = computed(() => {
  const definition = shownDefinition.value;
  if (!definition) return [];
  return orderNodesByLayout(definition.nodes, definition.edges).filter(
    (node) => node.type !== 'trigger',
  );
});

// Functions
function describeStepSubline(node: WorkflowNode): string {
  const config = node.data.config;
  if (node.type === 'agent' && 'agentId' in config) {
    return (
      agentsData.value?.agents.find((agent) => agent.id === config.agentId)
        ?.name ?? t(NODE_TYPE_LABEL_KEYS.agent)
    );
  }
  return t(NODE_TYPE_LABEL_KEYS[node.type]);
}

function runPath(run: WorkflowRunListItem): string {
  return `${workflowPath.value}/run/${run.id}`;
}

function describeDuration(run: WorkflowRunListItem): string {
  if (!run.startedAt || !run.finishedAt) return '';
  return formatRunDuration(
    new Date(run.finishedAt).getTime() - new Date(run.startedAt).getTime(),
  );
}

/** The run's error in words; an error we can't explain shows its raw message. */
function describeFailure(error: string): string {
  const words = describeRunError(error);
  return words.descriptionKey
    ? t(words.titleKey)
    : (words.rawMessage ?? t(words.titleKey));
}

/** The draft is already saved on the server, so publishing it is one request. */
async function publishDraft(): Promise<boolean> {
  try {
    await publishWorkflow(props.workflow.id);
    return true;
  } catch {
    // The mutation already surfaced a toast.
    return false;
  }
}
</script>

<template>
  <WorkflowSidePanel
    :open="open"
    :modal="false"
    :animated="animated"
    :title="workflow.name"
    @update:open="(isOpen) => !isOpen && emit('close')"
  >
    <template #header-end>
      <DropdownMenu>
        <DropdownMenuTrigger as-child>
          <Button
            variant="ghost"
            size="icon"
            class="text-icon"
            leading-icon="hugeicons:more-horizontal"
            :aria-label="t('workflow.detail.more')"
          />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem as-child>
            <NuxtLinkLocale :to="workflowPath">
              <Icon name="hugeicons:pencil-edit-02" />
              {{ t('workflow.detail.openEditor') }}
            </NuxtLinkLocale>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" @click="emit('delete')">
            <Icon name="hugeicons:delete-02" />
            {{ t('common.delete') }}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </template>

    <p v-if="workflow.description" class="text-small text-muted-foreground">
      {{ workflow.description }}
    </p>

    <dl class="flex flex-col gap-1.5 text-small">
      <div class="flex min-h-6 items-center gap-2">
        <dt class="w-24 shrink-0 text-muted-foreground">
          {{ t('workflow.detail.status') }}
        </dt>
        <dd>
          <Status
            :tone="isPublished ? 'ok' : 'neutral'"
            :label="
              isPublished
                ? t('workflow.detail.statusActive')
                : t('workflow.detail.statusDraft')
            "
          />
        </dd>
      </div>
      <div class="flex min-h-6 items-center gap-2">
        <dt class="w-24 shrink-0 text-muted-foreground">
          {{ t('workflow.detail.trigger') }}
        </dt>
        <dd class="flex min-w-0 items-center gap-2">
          <Icon :name="triggerIcon" class="size-3.5 shrink-0 text-icon" />
          <span class="truncate">{{ triggerLabel }}</span>
        </dd>
      </div>
      <div class="flex min-h-6 items-center gap-2">
        <dt class="w-24 shrink-0 text-muted-foreground">
          {{ t('workflow.detail.nextRun') }}
        </dt>
        <dd class="truncate">{{ nextRun }}</dd>
      </div>
      <div class="flex min-h-6 items-center gap-2">
        <dt class="w-24 shrink-0 text-muted-foreground">
          {{ t('workflow.detail.changed') }}
        </dt>
        <dd>{{ changedDate }}</dd>
      </div>
    </dl>

    <section v-if="steps.length > 0" class="flex flex-col gap-2.5">
      <div class="flex items-center justify-between">
        <h3
          class="text-caption font-medium tracking-wide text-muted-foreground uppercase"
        >
          {{ t('workflow.detail.steps') }}
        </h3>
        <NuxtLinkLocale
          :to="workflowPath"
          class="inline-flex items-center gap-0.5 text-small font-medium text-muted-foreground hover:text-foreground"
        >
          {{ t('workflow.detail.openEditor') }}
          <Icon name="hugeicons:arrow-right-01" class="size-3.5" />
        </NuxtLinkLocale>
      </div>
      <ol class="flex flex-col">
        <li v-for="(node, index) in steps" :key="node.id">
          <span
            v-if="index > 0"
            class="ml-10 block h-2 w-px bg-border-strong"
            aria-hidden="true"
          />
          <div class="flex min-h-9 items-center gap-3">
            <span class="w-4 shrink-0 text-caption text-muted-foreground">{{
              index + 1
            }}</span>
            <WorkflowStepMark :node="node" :size="24" />
            <span class="flex min-w-0 flex-1 flex-col">
              <span class="truncate text-small font-medium">{{
                node.data.label
              }}</span>
              <span class="truncate text-caption text-muted-foreground">{{
                describeStepSubline(node)
              }}</span>
            </span>
            <Badge v-if="failedNodeIds.has(node.id)" variant="danger" dot>
              {{ t('workflow.detail.failedLastRun') }}
            </Badge>
          </div>
        </li>
      </ol>
    </section>

    <section v-if="recentRuns.length > 0" class="flex flex-col gap-1.5">
      <div class="flex items-center justify-between">
        <h3
          class="text-caption font-medium tracking-wide text-muted-foreground uppercase"
        >
          {{ t('workflow.detail.recentRuns') }}
        </h3>
        <NuxtLinkLocale
          :to="`${workflowPath}?runs=1`"
          class="inline-flex items-center gap-0.5 text-small font-medium text-muted-foreground hover:text-foreground"
        >
          {{ t('workflow.detail.allRuns') }}
          <Icon name="hugeicons:arrow-right-01" class="size-3.5" />
        </NuxtLinkLocale>
      </div>
      <ul class="flex flex-col">
        <li
          v-for="(run, index) in recentRuns"
          :key="run.id"
          :class="index > 0 && 'border-t'"
        >
          <NuxtLinkLocale
            :to="runPath(run)"
            class="flex min-h-11 items-center gap-2.5"
          >
            <WorkflowRunStatusBadge :status="run.status" size="sm" />
            <span class="flex-1 truncate font-mono text-caption">{{
              formatShortDateTime(run.createdAt)
            }}</span>
            <span class="text-caption text-muted-foreground">{{
              describeDuration(run)
            }}</span>
          </NuxtLinkLocale>
          <Alert
            v-if="run.status === 'failed' && run.error"
            variant="destructive"
            class="mb-2"
          >
            <Icon data-slot="alert-icon" name="hugeicons:alert-circle" />
            <AlertTitle>{{ describeFailure(run.error) }}</AlertTitle>
          </Alert>
        </li>
      </ul>
    </section>

    <template #footer>
      <div class="ml-auto flex items-center gap-2">
        <Button
          :as="NuxtLinkLocale"
          :to="workflowPath"
          variant="outline"
          leading-icon="hugeicons:pencil-edit-02"
        >
          {{ t('workflow.detail.openEditor') }}
        </Button>
        <Button
          leading-icon="hugeicons:play"
          :disabled="!fullWorkflow"
          @click="isRunDialogOpen = true"
        >
          {{ t('workflow.detail.runNow') }}
        </Button>
      </div>
    </template>
  </WorkflowSidePanel>

  <WorkflowRunDialog
    v-if="fullWorkflow"
    v-model:open="isRunDialogOpen"
    :workflow="fullWorkflow"
    :has-unpublished-changes="hasUnpublishedChanges"
    :publish-draft="publishDraft"
  />
</template>
