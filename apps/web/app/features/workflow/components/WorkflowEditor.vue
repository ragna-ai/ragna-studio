<script setup lang="ts">
import type {
  FlowInsertTarget,
  TriggerConfig,
  RemoveStepPlan,
  WorkflowEdge,
  WorkflowNode,
  WorkflowNodeType,
} from '@repo/workflow';
import {
  insertStep,
  isExecutionEquivalent,
  layoutFlow,
  planRemoveStep,
  removeStep,
} from '@repo/workflow';
import { nanoid } from 'nanoid';
import { toast } from '~/lib/toast';
import { useGetAllAgents } from '~/features/agent/composables/useAgentApi';
import { usePanelSwap } from '~/features/workflow/composables/usePanelSwap';
import WorkflowCanvasSummary from '~/features/workflow/components/canvas/WorkflowCanvasSummary.vue';
import WorkflowCanvas from '~/features/workflow/components/WorkflowCanvas.vue';
import WorkflowTriggerList from '~/features/workflow/components/trigger/WorkflowTriggerList.vue';
import WorkflowTopBar from '~/features/workflow/components/WorkflowTopBar.vue';
import WorkflowRemoveStepDialog from '~/features/workflow/components/panel/WorkflowRemoveStepDialog.vue';
import WorkflowRunsPanel from '~/features/workflow/components/panel/WorkflowRunsPanel.vue';
import WorkflowSettingsPanel, {
  type WorkflowSettingsValue,
} from '~/features/workflow/components/panel/WorkflowSettingsPanel.vue';
import WorkflowStepPanel from '~/features/workflow/components/panel/WorkflowStepPanel.vue';
import WorkflowRunDialog from '~/features/workflow/components/WorkflowRunDialog.vue';
import WorkflowSaveStatus from '~/features/workflow/components/WorkflowSaveStatus.vue';
import {
  useDeleteWorkflow,
  useGetWorkflowRuns,
  usePublishWorkflow,
  useUpdateWorkflow,
} from '~/features/workflow/composables/useWorkflowApi';
import { useWorkflowAutosave } from '~/features/workflow/composables/useWorkflowAutosave';
import { createWorkflowNode } from '~/features/workflow/lib/default-node';
import { createTriggerConfig } from '~/features/workflow/lib/trigger-defaults';
import { toWorkflowDefinition } from '~/features/workflow/lib/serialize-definition';
import { getCompleteAgentIds } from '~/features/workflow/lib/agent-slot';
import {
  getBlockingMessage,
  getFirstInvalidNodeId,
  validateDraft,
} from '~/features/workflow/lib/validate-draft';
import type { Workflow } from '~/features/workflow/types';

// Imports

interface Props {
  workflow: Workflow;
}

type TriggerKind = TriggerConfig['kind'];
type WorkflowPanelKind = 'step' | 'settings' | 'runs';

interface AddStepEvent {
  target: FlowInsertTarget;
  type: WorkflowNodeType;
}

// Only the order of the steps matters for their numbers, not the sizes.
const STEP_SIZE = { width: 340, height: 64 };
const TRIGGER_SIZE = { width: 340, height: 40 };

// Props
const props = defineProps<Props>();

// Refs
// `workflow` comes from the vue-query cache, which is a readonly proxy, and
// its arrays are replaced wholesale on every refetch. The canvas needs its
// own mutable copy to edit locally and only push back on Save.
const nodes = ref<WorkflowNode[]>(
  structuredClone(toRaw(props.workflow.definition.nodes)),
);
const edges = ref<WorkflowEdge[]>(
  structuredClone(toRaw(props.workflow.definition.edges)),
);
const name = ref(props.workflow.name);
const description = ref(props.workflow.description ?? '');
const selectedNodeId = ref<string | null>(null);
const isRunDialogOpen = ref(false);
const isRunsOpen = ref(false);
const isSettingsOpen = ref(false);
// Set once the workflow is deleted, so leaving the page doesn't try to save it.
const isDeleted = ref(false);
const pendingRemoval = ref<RemoveStepPlan | null>(null);
// Kept after deselecting so the step panel still has content while it slides out.
const lastSelectedNode = ref<WorkflowNode | null>(null);

// The step, runs and settings panels share one slot; opening one replaces
// the others.
watch(selectedNodeId, (nodeId) => {
  if (nodeId) {
    isSettingsOpen.value = false;
    isRunsOpen.value = false;
  }
});

// Composables
const { mutateAsync: saveSettings, isPending: isSavingSettings } =
  useUpdateWorkflow();
const { mutateAsync: publishWorkflow, isPending: isPublishing } =
  usePublishWorkflow();
const { mutateAsync: deleteWorkflow } = useDeleteWorkflow();
const { data: runsData } = useGetWorkflowRuns(() => props.workflow.id);
const { data: agentsData } = useGetAllAgents();
const { t } = useI18n();
const route = useRoute();
const router = useRouter();
const { confirm } = useConfirmDialog();

const crumbs = computed<PageCrumb[]>(() => [
  { label: t('workflow.list.title'), to: '/workflow' },
  { label: name.value },
]);

// Computed
const selectedNode = computed(
  () => nodes.value.find((node) => node.id === selectedNodeId.value) ?? null,
);
const activePanel = computed<WorkflowPanelKind | null>(() => {
  if (selectedNode.value) {
    return 'step';
  }
  if (isSettingsOpen.value) {
    return 'settings';
  }
  return isRunsOpen.value ? 'runs' : null;
});
// A new workflow holds only its untouched trigger and asks what starts it.
const isChoosingTrigger = computed(
  () =>
    route.query.new !== undefined &&
    nodes.value.length === 1 &&
    nodes.value[0]?.type === 'trigger',
);
const { mountedPanel, isSwitchingPanels } = usePanelSwap(activePanel);
const isPanelOpen = computed(() => activePanel.value !== null);
const shownStepNode = computed(
  () => selectedNode.value ?? lastSelectedNode.value,
);
// The live canvas, serialized the same way Save/Publish send it, so it can
// be compared against what was last published.
const draftDefinition = computed(() =>
  toWorkflowDefinition(nodes.value, edges.value),
);
const hasUnpublishedChanges = computed(
  () =>
    !isExecutionEquivalent(
      draftDefinition.value,
      props.workflow.publishedDefinition,
    ),
);

const knownAgentIds = computed(() => getCompleteAgentIds(agentsData.value));
const validation = computed(() =>
  validateDraft(draftDefinition.value, knownAgentIds.value),
);

const {
  state: saveState,
  hasUnsavedChanges,
  saveNow,
} = useWorkflowAutosave(
  () => props.workflow.id,
  draftDefinition,
  () => validation.value.canSave,
);

const statusTone = computed(() => {
  if (props.workflow.schedulePaused) {
    return 'warn';
  }
  return props.workflow.publishedDefinition ? 'ok' : 'neutral';
});
const statusLabel = computed(() => {
  if (props.workflow.schedulePaused) {
    return t('workflow.schedulePaused.badge');
  }
  return props.workflow.publishedDefinition
    ? t('workflow.editor.status.active')
    : t('workflow.list.status.draft');
});

// The trigger isn't a numbered step, so the first step after it is 1.
const shownStepNumber = computed(() => {
  const { order } = layoutFlow(draftDefinition.value, (node) =>
    node.type === 'trigger' ? TRIGGER_SIZE : STEP_SIZE,
  );
  const steps = order.filter(
    (nodeId) =>
      nodes.value.find((node) => node.id === nodeId)?.type !== 'trigger',
  );
  return steps.indexOf(shownStepNode.value?.id ?? '') + 1;
});

const pendingBranchStepNames = computed(() =>
  (pendingRemoval.value?.branchStepIds ?? []).map(
    (stepId) =>
      nodes.value.find((node) => node.id === stepId)?.data.label ?? '',
  ),
);
const pendingRemovalName = computed(
  () =>
    nodes.value.find((node) => node.id === pendingRemoval.value?.nodeId)?.data
      .label ?? '',
);
// The plan outlives the dialog's close: the Remove button closes it before confirming.
const isRemoveDialogOpen = ref(false);

watch(selectedNode, (node) => {
  if (node) {
    lastSelectedNode.value = node;
  }
});

// Functions
function createEdgeId(): string {
  return `edge-${nanoid(8)}`;
}

function addStep({ target, type }: AddStepEvent) {
  const node = createWorkflowNode(type, { x: 0, y: 0 }, t);
  const next = insertStep(
    { nodes: nodes.value, edges: edges.value },
    target,
    node,
    createEdgeId,
  );
  nodes.value = next.nodes;
  edges.value = next.edges;
  selectedNodeId.value = node.id;
}

function requestRemoveSelectedStep() {
  const nodeId = selectedNodeId.value;
  if (!nodeId) {
    return;
  }
  const plan = planRemoveStep(
    { nodes: nodes.value, edges: edges.value },
    nodeId,
  );
  if (plan.branchStepIds.length > 0) {
    pendingRemoval.value = plan;
    isRemoveDialogOpen.value = true;
    return;
  }
  applyRemoval(plan);
}

function confirmRemoval() {
  if (!pendingRemoval.value) {
    return;
  }
  applyRemoval(pendingRemoval.value);
}

function applyRemoval(plan: RemoveStepPlan) {
  const next = removeStep(
    { nodes: nodes.value, edges: edges.value },
    plan,
    createEdgeId,
  );
  nodes.value = next.nodes;
  edges.value = next.edges;
  selectedNodeId.value = plan.replacementId;
}

function chooseTrigger(kind: TriggerKind) {
  const trigger = nodes.value[0];
  if (trigger?.type !== 'trigger') {
    return;
  }
  trigger.data.config = createTriggerConfig(kind);
  router.replace({ query: { ...route.query, new: undefined } });
  selectedNodeId.value = trigger.id;
}

function openSettings() {
  selectedNodeId.value = null;
  isRunsOpen.value = false;
  isSettingsOpen.value = true;
}

function openRuns() {
  selectedNodeId.value = null;
  isSettingsOpen.value = false;
  isRunsOpen.value = true;
}

async function saveWorkflowSettings(value: WorkflowSettingsValue) {
  try {
    await saveSettings({
      workflowId: props.workflow.id,
      name: value.name,
      description: value.description,
    });
  } catch {
    // The mutation already surfaced a toast; the panel stays open.
    return;
  }
  name.value = value.name;
  description.value = value.description;
  isSettingsOpen.value = false;
}

async function deleteThisWorkflow() {
  try {
    await deleteWorkflow(props.workflow.id);
  } catch {
    // The mutation already surfaced a toast; the panel stays open.
    return;
  }
  isDeleted.value = true;
  await navigateTo('/workflow');
}

function showBlockingMessage() {
  const { messageKey, count } = getBlockingMessage(validation.value);
  toast.error(t(messageKey, { count }, count));
}

function selectFirstInvalidStep(): boolean {
  const nodeId = getFirstInvalidNodeId(validation.value);
  if (!nodeId) {
    return false;
  }
  selectedNodeId.value = nodeId;
  return true;
}

function showWhyBlocked() {
  showBlockingMessage();
  selectFirstInvalidStep();
}

/** A problem without a step to open (the workflow as a whole) is explained in a toast. */
function showWhyNotSaved() {
  if (!selectFirstInvalidStep()) {
    showBlockingMessage();
  }
}

/** Saves the draft, then publishes it. Resolves false when either step did not happen. */
async function publishDraft(): Promise<boolean> {
  if (!validation.value.canPublish) {
    showWhyBlocked();
    return false;
  }
  const isSaved = await saveNow();
  if (!isSaved) {
    return false;
  }
  try {
    await publishWorkflow(props.workflow.id);
    return true;
  } catch {
    // The mutation already surfaced a toast.
    return false;
  }
}

async function confirmLeaving(): Promise<boolean> {
  return confirm({
    title: t('workflow.editor.leave.title'),
    message: t('workflow.editor.leave.message'),
    cancelLabel: t('workflow.editor.leave.stay'),
    confirmLabel: t('workflow.editor.leave.leave'),
    variant: 'destructive',
  });
}

// Hooks
// `?runs=1` opens the runs panel (the detail panel's "All runs" link), then the flag is dropped.
onMounted(() => {
  if (route.query.runs === undefined) {
    return;
  }
  openRuns();
  router.replace({ query: { ...route.query, runs: undefined } });
});

onBeforeRouteLeave(async () => {
  if (isDeleted.value) {
    return true;
  }
  const isSaved = await saveNow();
  return isSaved || (await confirmLeaving());
});

useEventListener(window, 'beforeunload', (event) => {
  if (hasUnsavedChanges.value) {
    event.preventDefault();
  }
});
</script>

<template>
  <PagePanel fill>
    <template #header>
      <WorkflowTopBar :crumbs="crumbs">
        <template #centre>
          <Status :tone="statusTone" :label="statusLabel" />
          <WorkflowSaveStatus
            v-if="!isChoosingTrigger"
            :state="saveState"
            :has-unpublished-changes="hasUnpublishedChanges"
            :steps-needing-attention="validation.nodeIssues.size"
            @retry="saveNow"
            @show-invalid-step="showWhyNotSaved"
          />
        </template>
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
            <Tooltip>
              <TooltipTrigger as-child>
                <Button
                  variant="ghost"
                  size="icon"
                  data-switches-panel
                  :aria-label="t('workflow.editor.settingsTitle')"
                  leading-icon="hugeicons:settings-02"
                  @click="openSettings"
                />
              </TooltipTrigger>
              <TooltipContent>{{
                t('workflow.editor.settingsTitle')
              }}</TooltipContent>
            </Tooltip>
          </TooltipProvider>
          <Button
            variant="outline"
            leading-icon="hugeicons:play"
            @click="isRunDialogOpen = true"
          >
            {{ t('common.run') }}
          </Button>
          <Button
            :disabled="isPublishing"
            :loading="isPublishing"
            @click="publishDraft"
          >
            {{ t('common.publish') }}
          </Button>
        </template>
      </WorkflowTopBar>
    </template>

    <div
      v-if="isChoosingTrigger"
      class="flex size-full justify-center bg-surface-subtle px-page pt-24"
    >
      <Card class="h-fit w-120">
        <CardHeader>
          <CardTitle>{{ t('workflow.editor.chooseTrigger.title') }}</CardTitle>
          <CardDescription>
            {{ t('workflow.editor.chooseTrigger.description') }}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <WorkflowTriggerList :searchable="false" @select="chooseTrigger" />
        </CardContent>
      </Card>
    </div>
    <div v-else class="size-full">
      <WorkflowCanvas
        v-model:nodes="nodes"
        v-model:edges="edges"
        :node-issues="validation.nodeIssues"
        :selected-node-id="selectedNodeId"
        :panel-open="isPanelOpen"
        @select-node="selectedNodeId = $event"
        @add-step="addStep"
      >
        <WorkflowCanvasSummary :nodes="nodes" />
      </WorkflowCanvas>
    </div>

    <WorkflowStepPanel
      v-if="mountedPanel === 'step' && shownStepNode"
      :open="activePanel === 'step'"
      :animated="!isSwitchingPanels"
      :workflow-id="workflow.id"
      :node="shownStepNode"
      :nodes="nodes"
      :edges="edges"
      :issues="validation.nodeIssues.get(shownStepNode.id) ?? []"
      :step-number="shownStepNumber"
      :schedule-paused="workflow.schedulePaused"
      @remove="requestRemoveSelectedStep"
      @close="selectedNodeId = null"
    />
    <WorkflowSettingsPanel
      v-if="mountedPanel === 'settings'"
      :open="activePanel === 'settings'"
      :animated="!isSwitchingPanels"
      :name="name"
      :description="description"
      :is-saving="isSavingSettings"
      :run-count="runsData?.runs.length"
      :created-at="workflow.createdAt"
      :updated-at="workflow.updatedAt"
      @save="saveWorkflowSettings"
      @delete="deleteThisWorkflow"
      @close="isSettingsOpen = false"
    />
    <WorkflowRunsPanel
      v-if="mountedPanel === 'runs'"
      :open="activePanel === 'runs'"
      :animated="!isSwitchingPanels"
      :workflow-id="workflow.id"
      :name="name"
      @close="isRunsOpen = false"
    />

    <WorkflowRemoveStepDialog
      v-model:open="isRemoveDialogOpen"
      :condition-name="pendingRemovalName"
      :branch-step-names="pendingBranchStepNames"
      @confirm="confirmRemoval"
    />
    <WorkflowRunDialog
      v-model:open="isRunDialogOpen"
      :workflow="workflow"
      :has-unpublished-changes="hasUnpublishedChanges"
      :publish-draft="publishDraft"
    />
  </PagePanel>
</template>
