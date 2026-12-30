<script setup lang="ts">
import { NuxtLinkLocale } from '#components';
import { getNextCronOccurrences, isExecutionEquivalent } from '@repo/workflow';
import type { WorkflowNode } from '@repo/workflow';
import SidePanelLayout from '~/components/side-panel/SidePanelLayout.vue';
import Status from '~/components/status/Status.vue';
import { useGetAllAgents } from '~/features/agent/composables/useAgentApi';
import WorkflowRunDialog from '~/features/workflow/components/WorkflowRunDialog.vue';
import WorkflowRunStatusBadge from '~/features/workflow/components/WorkflowRunStatusBadge.vue';
import WorkflowStepMark from '~/features/workflow/components/panel/WorkflowStepMark.vue';
import {
  useGetWorkflow,
  useGetWorkflowRun,
  useGetWorkflowRuns,
  usePublishWorkflow,
} from '~/features/workflow/composables/useWorkflowApi';
import { formatRunDuration } from '~/features/workflow/lib/format-run-duration';
import { describeRunError } from '~/features/workflow/lib/run-error-words';
import { describeConditionRule } from '~/features/workflow/lib/condition-words';
import { buildQuickViewPath } from '~/features/workflow/lib/quick-view-path';
import type { QuickViewBranch } from '~/features/workflow/lib/quick-view-path';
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
}

// Props
const props = defineProps<Props>();

// Emits
const emit = defineEmits<{
  (e: 'delete'): void;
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
// The steps that broke the latest run. A run cut off by a time limit can leave its step
// 'running' instead of 'failed', so a failed run falls back to its running steps.
const failedNodeIds = computed(() => {
  const run = latestRunData.value?.run;
  if (!run) return new Set<string>();
  const failedSteps = run.steps.filter((step) => step.status === 'failed');
  const brokenSteps =
    failedSteps.length > 0 || run.status !== 'failed'
      ? failedSteps
      : run.steps.filter((step) => step.status === 'running');
  return new Set(brokenSteps.map((step) => step.nodeId));
});
// Only the latest run is loaded, so only it can name the step that failed.
const latestFailedStepLabel = computed(
  () =>
    shownDefinition.value?.nodes.find((node) =>
      failedNodeIds.value.has(node.id),
    )?.data.label,
);

const quickViewPath = computed(() => {
  const definition = shownDefinition.value;
  if (!definition) return { rows: [], hiddenRowCount: 0 };
  return buildQuickViewPath(definition, failedNodeIds.value);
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

function describeConditionSubline(node: WorkflowNode): string {
  const config = node.data.config;
  const rule = 'operator' in config ? [describeConditionRule(config, t)] : [];
  return [t(NODE_TYPE_LABEL_KEYS.condition), ...rule].join(' · ');
}

const BRANCH_LABEL_KEYS: Record<QuickViewBranch['handle'], string> = {
  true: 'workflow.canvas.branchYes',
  false: 'workflow.canvas.branchNo',
};

/** "A → B", "A → +3 steps", "+1 condition" or "Ends here". */
function describeBranch(branch: QuickViewBranch): string {
  const parts = [...branch.shownLabels];
  if (branch.hiddenStepCount > 0) {
    parts.push(
      t(
        'workflow.detail.moreSteps',
        { count: branch.hiddenStepCount },
        branch.hiddenStepCount,
      ),
    );
  }
  if (branch.nestedConditionCount > 0) {
    parts.push(
      t(
        'workflow.detail.nestedConditions',
        { count: branch.nestedConditionCount },
        branch.nestedConditionCount,
      ),
    );
  }
  return parts.length > 0 ? parts.join(' → ') : t('workflow.detail.endsHere');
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

/** The latest run names its failed step; older runs show the title only. */
function describeRunAlert(run: WorkflowRunListItem, error: string): string {
  const title = describeFailure(error);
  const stepLabel =
    run.id === latestRunId.value ? latestFailedStepLabel.value : undefined;
  return stepLabel
    ? t('workflow.detail.runFailure', { step: stepLabel, title })
    : title;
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
  <SidePanelLayout :title="workflow.name">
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

    <section v-if="quickViewPath.rows.length > 0" class="flex flex-col gap-2.5">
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
        <li
          v-for="(row, index) in quickViewPath.rows"
          :key="row.node.id"
          data-testid="quick-view-row"
        >
          <span
            v-if="index > 0"
            class="ml-3 block h-2 w-px bg-border-strong"
            aria-hidden="true"
          />
          <div class="flex min-h-9 items-center gap-3">
            <WorkflowStepMark :node="row.node" :size="24" />
            <span class="flex min-w-0 flex-1 flex-col">
              <span class="truncate text-small font-medium">{{
                row.node.data.label
              }}</span>
              <span class="truncate text-caption text-muted-foreground">{{
                row.kind === 'decision'
                  ? describeConditionSubline(row.node)
                  : describeStepSubline(row.node)
              }}</span>
            </span>
            <Badge
              v-if="row.kind === 'step' && failedNodeIds.has(row.node.id)"
              variant="danger"
              dot
            >
              {{ t('workflow.detail.failedLastRun') }}
            </Badge>
          </div>
          <template v-if="row.kind === 'decision'">
            <div
              v-for="(branch, branchIndex) in row.branches"
              :key="branch.handle"
              class="relative ml-3 flex min-h-7 items-center"
              :class="[
                branchIndex === 0 || index < quickViewPath.rows.length - 1
                  ? 'border-l border-border-strong'
                  : 'before:absolute before:top-0 before:left-0 before:h-1/2 before:w-px before:bg-border-strong',
              ]"
              data-testid="quick-view-branch"
            >
              <span
                class="h-px w-6 shrink-0 bg-border-strong"
                aria-hidden="true"
              />
              <span class="mr-2 w-12 shrink-0">
                <Badge variant="neutral">{{
                  t(BRANCH_LABEL_KEYS[branch.handle])
                }}</Badge>
              </span>
              <span
                class="min-w-0 flex-1 truncate text-small text-muted-foreground"
                >{{ describeBranch(branch) }}</span
              >
              <span
                v-if="branch.failedStepLabel"
                class="ml-2 max-w-1/2 shrink-0 truncate text-caption text-status-danger-fg"
              >
                {{
                  t('workflow.detail.branchFailed', {
                    step: branch.failedStepLabel,
                  })
                }}
              </span>
            </div>
          </template>
        </li>
      </ol>
      <NuxtLinkLocale
        v-if="quickViewPath.hiddenRowCount > 0"
        :to="workflowPath"
        class="text-small text-muted-foreground hover:text-foreground"
      >
        {{
          t(
            'workflow.detail.moreRows',
            { count: quickViewPath.hiddenRowCount },
            quickViewPath.hiddenRowCount,
          )
        }}
      </NuxtLinkLocale>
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
            <AlertTitle>{{ describeRunAlert(run, run.error) }}</AlertTitle>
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
  </SidePanelLayout>

  <WorkflowRunDialog
    v-if="fullWorkflow"
    v-model:open="isRunDialogOpen"
    :workflow="fullWorkflow"
    :has-unpublished-changes="hasUnpublishedChanges"
    :publish-draft="publishDraft"
  />
</template>
