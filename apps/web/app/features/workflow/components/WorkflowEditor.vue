<script setup lang="ts">
import type {
  FlowInsertTarget,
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
import WorkflowCanvas from '~/features/workflow/components/WorkflowCanvas.vue';
import WorkflowRemoveStepDialog from '~/features/workflow/components/panel/WorkflowRemoveStepDialog.vue';
import WorkflowSettingsPanel from '~/features/workflow/components/panel/WorkflowSettingsPanel.vue';
import WorkflowStepPanel from '~/features/workflow/components/panel/WorkflowStepPanel.vue';
import WorkflowRunDialog from '~/features/workflow/components/WorkflowRunDialog.vue';
import WorkflowRunsList from '~/features/workflow/components/WorkflowRunsList.vue';
import {
  usePublishWorkflow,
  useUpdateWorkflow,
} from '~/features/workflow/composables/useWorkflowApi';
import { createWorkflowNode } from '~/features/workflow/lib/default-node';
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
const isRunsListOpen = ref(false);
const isSettingsOpen = ref(false);
const pendingRemoval = ref<RemoveStepPlan | null>(null);

// The step panel and the settings panel share one slot; opening one
// replaces the other.
watch(selectedNodeId, (nodeId) => {
  if (nodeId) {
    isSettingsOpen.value = false;
  }
});

// Composables
const { mutateAsync: saveWorkflow, isPending: isSaving } = useUpdateWorkflow();
const { mutateAsync: publishWorkflow, isPending: isPublishing } =
  usePublishWorkflow();
const { data: agentsData } = useGetAllAgents();
const { t } = useI18n();

const crumbs = computed<PageCrumb[]>(() => [
  { label: t('workflow.list.title'), to: '/workflow' },
  { label: name.value },
]);

// Computed
const selectedNode = computed(
  () => nodes.value.find((node) => node.id === selectedNodeId.value) ?? null,
);
const isPanelOpen = computed(
  () => !!selectedNode.value || isSettingsOpen.value,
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
const selectedStepNumber = computed(() => {
  const { order } = layoutFlow(draftDefinition.value, (node) =>
    node.type === 'trigger' ? TRIGGER_SIZE : STEP_SIZE,
  );
  const steps = order.filter(
    (nodeId) =>
      nodes.value.find((node) => node.id === nodeId)?.type !== 'trigger',
  );
  return steps.indexOf(selectedNodeId.value ?? '') + 1;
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
const isRemoveDialogOpen = computed({
  get: () => pendingRemoval.value !== null,
  set: (isOpen) => {
    if (!isOpen) {
      pendingRemoval.value = null;
    }
  },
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
    return;
  }
  applyRemoval(plan);
}

function confirmRemoval() {
  if (!pendingRemoval.value) {
    return;
  }
  applyRemoval(pendingRemoval.value);
  pendingRemoval.value = null;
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

function openSettings() {
  selectedNodeId.value = null;
  isSettingsOpen.value = true;
}

async function handleSaveSettings(value: {
  name: string;
  description: string;
}) {
  name.value = value.name;
  description.value = value.description;
  await handleSaveDetails();
}

async function handleSaveDetails() {
  await saveWorkflow({
    workflowId: props.workflow.id,
    name: name.value,
    description: description.value || undefined,
  });
}

function isBlocked(isAllowed: boolean): boolean {
  if (isAllowed) {
    return false;
  }
  showWhyBlocked();
  return true;
}

function showWhyBlocked() {
  const { messageKey, count } = getBlockingMessage(validation.value);
  toast.error(t(messageKey, { count }, count));
  const nodeId = getFirstInvalidNodeId(validation.value);
  if (nodeId) {
    selectedNodeId.value = nodeId;
  }
}

async function saveDraft() {
  await saveWorkflow({
    workflowId: props.workflow.id,
    name: name.value,
    description: description.value || undefined,
    definition: draftDefinition.value,
  });
}

async function handleSave() {
  if (isBlocked(validation.value.canSave)) {
    return;
  }
  await saveDraft();
}

async function handlePublish() {
  if (isBlocked(validation.value.canPublish)) {
    return;
  }
  try {
    await saveDraft();
    await publishWorkflow(props.workflow.id);
  } catch {
    // Both mutations already surface a toast on failure.
  }
}
</script>

<template>
  <PagePanel fill>
    <template #header>
      <div class="relative">
        <NavTopBar>
          <NavBreadcrumb :crumbs="crumbs" />
          <div
            v-if="!isPanelOpen"
            class="absolute top-1/2 left-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center gap-3"
          >
            <Status :tone="statusTone" :label="statusLabel" />
            <span
              v-if="hasUnpublishedChanges"
              class="flex items-center gap-1 text-caption text-status-warn-fg"
            >
              <Icon name="hugeicons:alert-02" class="size-3.5" />
              {{ t('workflow.editor.unpublishedChanges') }}
            </span>
          </div>
          <template #right>
            <Button
              variant="ghost"
              leading-icon="hugeicons:clock-01"
              @click="isRunsListOpen = true"
            >
              {{ t('workflow.editor.runs') }}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              :aria-label="t('workflow.editor.settingsTitle')"
              leading-icon="hugeicons:settings-02"
              @click="openSettings"
            />
            <Button
              variant="outline"
              :disabled="isSaving"
              :loading="isSaving"
              @click="handleSave"
            >
              {{ t('common.save') }}
            </Button>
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
              @click="handlePublish"
            >
              {{ t('common.publish') }}
            </Button>
          </template>
        </NavTopBar>
      </div>
    </template>

    <div class="size-full">
      <WorkflowCanvas
        v-model:nodes="nodes"
        v-model:edges="edges"
        :node-issues="validation.nodeIssues"
        :selected-node-id="selectedNodeId"
        :panel-open="isPanelOpen"
        @select-node="selectedNodeId = $event"
        @add-step="addStep"
      />
    </div>

    <WorkflowStepPanel
      v-if="selectedNode"
      :workflow-id="workflow.id"
      :node="selectedNode"
      :issues="validation.nodeIssues.get(selectedNode.id) ?? []"
      :step-number="selectedStepNumber"
      @remove="requestRemoveSelectedStep"
      @close="selectedNodeId = null"
    />
    <WorkflowSettingsPanel
      v-else-if="isSettingsOpen"
      :name="name"
      :description="description"
      @save="handleSaveSettings"
      @close="isSettingsOpen = false"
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
      :draft-definition="draftDefinition"
      :can-publish="validation.canPublish"
      @publish-blocked="showWhyBlocked"
    />
    <WorkflowRunsList
      v-model:open="isRunsListOpen"
      :workflow-id="workflow.id"
    />
  </PagePanel>
</template>
