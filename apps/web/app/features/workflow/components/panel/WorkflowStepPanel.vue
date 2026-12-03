<script setup lang="ts">
import type { WorkflowEdge, WorkflowNode } from '@repo/workflow';
import WorkflowSidePanel from '~/features/workflow/components/panel/WorkflowSidePanel.vue';
import WorkflowAgentConfigForm from '~/features/workflow/components/config/WorkflowAgentConfigForm.vue';
import WorkflowConditionConfigForm from '~/features/workflow/components/config/WorkflowConditionConfigForm.vue';
import WorkflowTeamConfigForm from '~/features/workflow/components/config/WorkflowTeamConfigForm.vue';
import WorkflowToolConfigForm from '~/features/workflow/components/config/WorkflowToolConfigForm.vue';
import WorkflowTransformConfigForm from '~/features/workflow/components/config/WorkflowTransformConfigForm.vue';
import WorkflowTriggerConfigForm from '~/features/workflow/components/config/WorkflowTriggerConfigForm.vue';
import WorkflowStepLastRun from '~/features/workflow/components/panel/WorkflowStepLastRun.vue';
import WorkflowStepMark from '~/features/workflow/components/panel/WorkflowStepMark.vue';
import {
  findBranchTargets,
  describeInputSource,
} from '~/features/workflow/lib/step-neighbours';
import { describeTrigger } from '~/features/workflow/lib/trigger-words';
import { useLatestRunStep } from '~/features/workflow/composables/useLatestRunStep';
import { NODE_TYPE_LABEL_KEYS } from '~/features/workflow/types/node-data';
import type { WorkflowFieldIssue } from '~/features/workflow/types/validation';

// Imports

type StepTab = 'setup' | 'lastRun';

interface Props {
  open: boolean;
  /** False while another panel takes this one's place. */
  animated: boolean;
  workflowId: string;
  /** A reference into the editor's own nodes array, so editing its fields updates the canvas live. */
  node: WorkflowNode;
  issues: readonly WorkflowFieldIssue[];
  /** The workflow's schedule is paused; the trigger form explains it. */
  schedulePaused: boolean;
  /** The whole graph, to name the steps before and after this one. */
  nodes: readonly WorkflowNode[];
  edges: readonly WorkflowEdge[];
  /** Position among the steps, without the trigger. */
  stepNumber: number;
}

// Props
const props = defineProps<Props>();

// Emits
const emit = defineEmits<{
  (e: 'remove'): void;
  (e: 'close'): void;
}>();

// Refs
const activeTab = ref<StepTab>('setup');

// Composables
const { t } = useI18n();
const formatLocale = useFormatLocale();
const { step: lastRunStep, isLoading: isLoadingLastRun } = useLatestRunStep(
  () => props.workflowId,
  () => props.node.id,
);

// Computed
const isTrigger = computed(() => props.node.type === 'trigger');
const kindLabel = computed(() => t(NODE_TYPE_LABEL_KEYS[props.node.type]));
const meta = computed(() =>
  isTrigger.value
    ? kindLabel.value
    : t('workflow.panel.stepMeta', {
        n: props.stepNumber,
        kind: kindLabel.value,
      }),
);
// A trigger is named by what starts it, so its title is read-only.
const panelTitle = computed(() =>
  props.node.type === 'trigger'
    ? describeTrigger(props.node.data.config, t, formatLocale.value)
    : props.node.data.label,
);
const inputSource = computed(() => describeInputSource(props, props.node.id));
const branchTargets = computed(() => findBranchTargets(props, props.node.id));
const lastRunFailed = computed(() => lastRunStep.value?.status === 'failed');

// Hooks
// Another step starts on its Setup tab.
watch(
  () => props.node.id,
  () => {
    activeTab.value = 'setup';
  },
);
</script>

<template>
  <WorkflowSidePanel
    :modal="false"
    :open="open"
    :animated="animated"
    :title="panelTitle"
    @update:open="(isOpen) => !isOpen && emit('close')"
  >
    <template #header-start>
      <WorkflowStepMark :node="node" />
    </template>
    <template v-if="!isTrigger" #title>
      <Input
        v-model="node.data.label"
        :aria-label="t('workflow.panel.stepName')"
        class="h-6 rounded-sm border-transparent bg-transparent px-1 py-0 text-title-sm font-semibold shadow-none hover:border-input focus-visible:border-input focus-visible:ring-0 focus-visible:ring-offset-0 dark:bg-transparent"
      />
    </template>
    <template #meta>{{ meta }}</template>

    <template v-if="!isTrigger" #tabs>
      <Tabs v-model="activeTab">
        <TabsList
          class="h-10 w-full justify-start gap-5 rounded-none border-b bg-transparent px-6 py-0"
        >
          <TabsTrigger
            value="setup"
            class="relative h-full flex-none rounded-none border-0 px-0 py-0 data-[state=active]:bg-transparent data-[state=active]:font-semibold data-[state=active]:shadow-none data-[state=active]:after:absolute data-[state=active]:after:inset-x-0 data-[state=active]:after:-bottom-px data-[state=active]:after:h-0.5 data-[state=active]:after:bg-foreground dark:data-[state=active]:border-0 dark:data-[state=active]:bg-transparent"
          >
            {{ t('workflow.panel.tabSetup') }}
          </TabsTrigger>
          <TabsTrigger
            value="lastRun"
            class="relative h-full flex-none rounded-none border-0 px-0 py-0 data-[state=active]:bg-transparent data-[state=active]:font-semibold data-[state=active]:shadow-none data-[state=active]:after:absolute data-[state=active]:after:inset-x-0 data-[state=active]:after:-bottom-px data-[state=active]:after:h-0.5 data-[state=active]:after:bg-foreground dark:data-[state=active]:border-0 dark:data-[state=active]:bg-transparent"
          >
            {{ t('workflow.panel.tabLastRun') }}
            <span
              v-if="lastRunFailed"
              class="size-1.5 rounded-full bg-status-danger"
              role="img"
              :aria-label="t('workflow.panel.lastRun.failedMarker')"
            />
          </TabsTrigger>
        </TabsList>
      </Tabs>
    </template>

    <WorkflowStepLastRun
      v-if="activeTab === 'lastRun' && !isTrigger"
      :step="lastRunStep"
      :is-loading="isLoadingLastRun"
    />
    <template v-else>
      <WorkflowTriggerConfigForm
        v-if="node.type === 'trigger'"
        :node="node"
        :schedule-paused="schedulePaused"
      />
      <WorkflowAgentConfigForm
        v-else-if="node.type === 'agent'"
        :node="node"
        :issues="issues"
        :input-source="inputSource"
      />
      <WorkflowToolConfigForm v-else-if="node.type === 'tool'" :node="node" />
      <WorkflowConditionConfigForm
        v-else-if="node.type === 'condition'"
        :node="node"
        :input-source="inputSource"
        :branch-targets="branchTargets"
      />
      <WorkflowTransformConfigForm
        v-else-if="node.type === 'transform'"
        :node="node"
        :input-source="inputSource"
      />
      <WorkflowTeamConfigForm
        v-else-if="node.type === 'team'"
        :node="node"
        :issues="issues"
      />
    </template>

    <template v-if="!isTrigger" #footer>
      <Button
        variant="ghost"
        leading-icon="hugeicons:delete-02"
        @click="emit('remove')"
      >
        {{ t('workflow.panel.removeStep') }}
      </Button>
    </template>
  </WorkflowSidePanel>
</template>
