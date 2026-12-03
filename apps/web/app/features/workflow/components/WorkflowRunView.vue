<script setup lang="ts">
import type { WorkflowEdge } from '@repo/workflow';
import { NuxtLinkLocale } from '#components';
import { Shimmer } from '~/components/ai-elements/shimmer';
import WorkflowRunSummary from '~/features/workflow/components/canvas/WorkflowRunSummary.vue';
import WorkflowRunsPanel from '~/features/workflow/components/panel/WorkflowRunsPanel.vue';
import WorkflowRunStepPanel from '~/features/workflow/components/panel/WorkflowRunStepPanel.vue';
import WorkflowCanvas from '~/features/workflow/components/WorkflowCanvas.vue';
import WorkflowTopBar from '~/features/workflow/components/WorkflowTopBar.vue';
import {
  useCancelWorkflowRun,
  useGetWorkflow,
  useGetWorkflowRun,
} from '~/features/workflow/composables/useWorkflowApi';
import { usePanelSwap } from '~/features/workflow/composables/usePanelSwap';
import {
  orderNodesByLayout,
  pickStepToOpen,
} from '~/features/workflow/lib/run-step-order';
import type { WorkflowRunStep } from '~/features/workflow/types';
import type { RenderableWorkflowNode } from '~/features/workflow/types/node-data';

// A run only keeps polling while it can still change; every other status
// (completed, failed, cancelled, suspended) is final for the run view.
const ACTIVE_STATUSES = new Set(['pending', 'running']);
const POLL_INTERVAL_MS = 1500;

type RunPanelKind = 'step' | 'runs';

interface Props {
  workflowId: string;
  runId: string;
}

// Props
const props = defineProps<Props>();

// Refs
const selectedNodeId = ref<string | null>(null);
const isRunsOpen = ref(false);
// The step panel opens by itself on the first visit only: polling must not reopen it.
const hasOpenedFirstStep = ref(false);

// A step and the runs list share one Sheet slot; opening one replaces the other.
watch(selectedNodeId, (nodeId) => {
  if (nodeId) isRunsOpen.value = false;
});

// Composables
const { data, error: runError } = useGetWorkflowRun(
  () => props.workflowId,
  () => props.runId,
  {
    refetchInterval: (query) => {
      const status = query.state.data?.run.status;
      return status && ACTIVE_STATUSES.has(status) ? POLL_INTERVAL_MS : false;
    },
  },
);
const { mutate: cancelRun, isPending: isCancelling } = useCancelWorkflowRun(
  () => props.workflowId,
  () => props.runId,
);
// For the breadcrumb's workflow-name crumb and the runs list.
const { data: workflowData } = useGetWorkflow(() => props.workflowId);
const { t } = useI18n();
const { formatShortDateTime } = useDateTimeFormat();

// Computed
const run = computed(() => data.value?.run ?? null);
const workflowName = computed(() => workflowData.value?.workflow.name ?? '…');

const stepByNodeId = computed(() => {
  const steps = run.value?.steps ?? [];
  return new Map(steps.map((step) => [step.nodeId, step]));
});

// The canvas is read-only here, but WorkflowCanvas still expects writable
// v-model:nodes/edges (VueFlow syncs measured dimensions back on mount even
// when dragging is disabled). The setters are intentional no-ops: the run's
// step data is the only source of truth.
const nodes = computed<RenderableWorkflowNode[]>({
  get: () =>
    (run.value?.definition.nodes ?? []).map((node) => {
      const step = stepByNodeId.value.get(node.id);
      return {
        ...node,
        data: {
          ...node.data,
          stepStatus: step?.status,
          stepToolCallCount: countTraceToolCalls(step),
        },
      } as RenderableWorkflowNode;
    }),
  set: () => {},
});
const edges = computed<WorkflowEdge[]>({
  get: () => run.value?.definition.edges ?? [],
  set: () => {},
});
const orderedNodes = computed(() =>
  orderNodesByLayout(nodes.value, edges.value),
);

const activePanel = computed<RunPanelKind | null>(() => {
  if (selectedNodeId.value) return 'step';
  return isRunsOpen.value ? 'runs' : null;
});
const { mountedPanel, isSwitchingPanels } = usePanelSwap(activePanel);

const isCancellable = computed(
  () => !!run.value && ACTIVE_STATUSES.has(run.value.status),
);

const crumbs = computed<PageCrumb[]>(() => [
  { label: t('workflow.list.title'), to: '/workflow' },
  { label: workflowName.value, to: `/workflow/${props.workflowId}` },
  {
    label: run.value
      ? t('workflow.run.breadcrumb', {
          date: formatShortDateTime(run.value.createdAt),
        })
      : '…',
  },
]);

// Functions
// Sums tool calls across every trace step, so the canvas badge shows the
// step's total regardless of which AI SDK loop step they happened in.
function countTraceToolCalls(
  step: WorkflowRunStep | undefined,
): number | undefined {
  if (!step?.trace) return undefined;
  return step.trace.reduce(
    (total, traceStep) => total + traceStep.toolCalls.length,
    0,
  );
}

function openRuns() {
  selectedNodeId.value = null;
  isRunsOpen.value = true;
}

// Hooks
watch(
  run,
  (loadedRun) => {
    if (!loadedRun || hasOpenedFirstStep.value) return;
    // A run that just started has no steps yet: wait for the first one, unless a panel is already open.
    if (selectedNodeId.value || isRunsOpen.value) {
      hasOpenedFirstStep.value = true;
      return;
    }
    const nodeId = pickStepToOpen(orderedNodes.value, stepByNodeId.value);
    if (!nodeId) return;
    hasOpenedFirstStep.value = true;
    selectedNodeId.value = nodeId;
  },
  { immediate: true },
);
</script>

<template>
  <PagePanel fill>
    <template #header>
      <WorkflowTopBar :crumbs="crumbs">
        <template #right>
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger as-child>
                <Button
                  variant="ghost"
                  size="icon"
                  data-switches-panel
                  :aria-label="t('workflow.editor.runs')"
                  leading-icon="hugeicons:clock-01"
                  @click="openRuns"
                />
              </TooltipTrigger>
              <TooltipContent>{{ t('workflow.editor.runs') }}</TooltipContent>
            </Tooltip>
          </TooltipProvider>
          <Button
            v-if="isCancellable"
            variant="outline"
            :disabled="isCancelling"
            @click="cancelRun()"
          >
            {{ t('workflow.run.cancelRun') }}
          </Button>
          <Button
            v-else
            :as="NuxtLinkLocale"
            :to="`/workflow/${workflowId}`"
            variant="outline"
            leading-icon="hugeicons:pencil-edit-02"
          >
            {{ t('workflow.run.openEditor') }}
          </Button>
        </template>
      </WorkflowTopBar>
    </template>

    <div v-if="run" class="size-full">
      <WorkflowCanvas
        v-model:nodes="nodes"
        v-model:edges="edges"
        readonly
        :selected-node-id="selectedNodeId"
        :panel-open="activePanel !== null"
        @select-node="selectedNodeId = $event"
      >
        <WorkflowRunSummary
          :status="run.status"
          :triggered-by="run.triggeredBy"
          :created-at="run.createdAt"
          :started-at="run.startedAt"
          :finished-at="run.finishedAt"
        />
      </WorkflowCanvas>

      <WorkflowRunStepPanel
        v-if="mountedPanel === 'step'"
        v-model:node-id="selectedNodeId"
        :animated="!isSwitchingPanels"
        :nodes="orderedNodes"
        :open="activePanel === 'step'"
        :step-by-node-id="stepByNodeId"
        @close="selectedNodeId = null"
      />
      <WorkflowRunsPanel
        v-if="mountedPanel === 'runs'"
        :modal="false"
        :open="activePanel === 'runs'"
        :animated="!isSwitchingPanels"
        :workflow-id="workflowId"
        :name="workflowName"
        :current-run-id="runId"
        @close="isRunsOpen = false"
      />
    </div>
    <div
      v-else-if="runError"
      class="flex h-full w-full items-center justify-center"
    >
      <p class="text-sm text-stone-500">
        {{ runError.message || t('workflow.run.loadError') }}
      </p>
    </div>
    <div v-else class="flex h-full w-full items-center justify-center">
      <Shimmer class="h-6 w-48">{{ t('workflow.run.loading') }}</Shimmer>
    </div>
  </PagePanel>
</template>
