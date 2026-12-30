<script setup lang="ts">
import type { WorkflowNodeType } from '@repo/workflow';
import type { Node, NodeProps } from '@xyflow/vue';
import { Handle, Position } from '@xyflow/vue';
import AgentMark from '~/features/agent/components/AgentMark.vue';
import { useGetAllAgents } from '~/features/agent/composables/useAgentApi';
import WorkflowRunStatusBadge from '~/features/workflow/components/WorkflowRunStatusBadge.vue';
import { getAgentSlotLabel } from '~/features/workflow/lib/agent-slot';
import { describeConditionRule } from '~/features/workflow/lib/condition-words';
import { describeTrigger } from '~/features/workflow/lib/trigger-words';
import { NODE_TYPE_LABEL_KEYS } from '~/features/workflow/types/node-data';
import type { WorkflowNodeData } from '~/features/workflow/types/node-data';
import type { WorkflowFieldIssue } from '~/features/workflow/types/validation';
import { cn } from '~/lib/utils';

// Imports

interface Props extends NodeProps<Node<WorkflowNodeData, WorkflowNodeType>> {
  issues?: readonly WorkflowFieldIssue[];
  /** Run status badge in the title row; the run view turns it on. */
  showStatus?: boolean;
  /** Spinner, failure dot and issue icon at the right; the run view turns it off. */
  showIndicator?: boolean;
}

type BorderTone = 'agent' | 'danger' | 'ink';

const SUMMARY_SEPARATOR = ' · ';

const TYPE_ICON: Record<Exclude<WorkflowNodeType, 'trigger'>, string> = {
  agent: 'hugeicons:robotic',
  tool: 'hugeicons:wrench-01',
  condition: 'hugeicons:git-branch',
  transform: 'hugeicons:shuffle',
  team: 'hugeicons:user-group',
};

const BORDER_CLASS: Record<BorderTone, string> = {
  agent: 'border-agent ring-agent',
  danger: 'border-status-danger ring-status-danger',
  ink: 'border-foreground ring-foreground',
};

// Props
const props = withDefaults(defineProps<Props>(), {
  issues: () => [],
  showStatus: false,
  showIndicator: true,
});

// Composables
// vue-query dedupes this by key: one shared fetch for the whole canvas.
const { data: agentsData } = useGetAllAgents();
const { t } = useI18n();
const formatLocale = useFormatLocale();

// Computed
const config = computed(() => props.data.config);
const stepStatus = computed(() => props.data.stepStatus);
const isRunning = computed(() => stepStatus.value === 'running');
const isFailed = computed(() => stepStatus.value === 'failed');
const hasStatusBadge = computed(
  () =>
    props.showStatus && !!stepStatus.value && stepStatus.value !== 'pending',
);

const firstIssueMessage = computed(() => {
  const [firstIssue] = props.issues;
  return firstIssue ? t(firstIssue.messageKey) : undefined;
});
const isInvalid = computed(() => !!firstIssueMessage.value);

// An invalid step stays red even while open; an open failed step shows as selected.
const borderTone = computed<BorderTone | null>(() => {
  if (isInvalid.value) return 'danger';
  if (props.selected) return 'ink';
  if (isRunning.value) return 'agent';
  if (isFailed.value) return 'danger';
  return null;
});
const hasThickBorder = computed(() => isRunning.value || props.selected);

const agentId = computed(() =>
  'agentId' in config.value ? config.value.agentId : '',
);
const selectedAgent = computed(() =>
  props.type === 'agent'
    ? agentsData.value?.agents.find((agent) => agent.id === agentId.value)
    : undefined,
);

const triggerIcon = computed(() =>
  'kind' in config.value && config.value.kind === 'schedule'
    ? 'hugeicons:clock-01'
    : 'hugeicons:play',
);
const triggerLabel = computed(() =>
  'kind' in config.value
    ? describeTrigger(config.value, t, formatLocale.value)
    : '',
);

const agentSummary = computed(() => {
  if (!agentId.value) {
    return [t(NODE_TYPE_LABEL_KEYS.agent), t('workflow.node.pickAgent')].join(
      SUMMARY_SEPARATOR,
    );
  }
  const agentName = getAgentSlotLabel(agentId.value, agentsData.value, t);
  const modelName = selectedAgent.value?.aiModel?.displayName;
  return [agentName, modelName].filter(Boolean).join(SUMMARY_SEPARATOR);
});

const summary = computed(() => {
  switch (props.type) {
    case 'agent':
      return agentSummary.value;
    case 'condition':
      return 'operator' in config.value
        ? [
            t('workflow.nodeType.condition'),
            describeConditionRule(config.value, t),
          ].join(SUMMARY_SEPARATOR)
        : '';
    case 'transform':
      return t('workflow.node.transformSummary');
    case 'team':
      return 'members' in config.value
        ? t('workflow.node.teamSummary', config.value.members.length + 1)
        : '';
    default:
      return t(NODE_TYPE_LABEL_KEYS[props.type]);
  }
});
</script>

<template>
  <div class="relative">
    <Handle
      v-if="type !== 'trigger'"
      type="target"
      :position="Position.Top"
      :connectable="false"
      class="pointer-events-none opacity-0"
    />

    <div
      v-if="type === 'trigger'"
      class="flex h-10 w-85 cursor-pointer items-center justify-center"
    >
      <span
        :class="
          cn(
            'inline-flex h-10 items-center gap-2 rounded-full bg-primary px-4 text-body font-medium text-primary-foreground',
            selected && 'ring-2 ring-foreground ring-offset-2',
          )
        "
      >
        <Icon :name="triggerIcon" class="size-4" />
        {{ triggerLabel }}
      </span>
    </div>

    <div
      v-else
      :class="
        cn(
          'flex h-16 w-85 cursor-pointer items-center gap-3 rounded-lg border bg-background px-3 shadow-xs',
          borderTone ? BORDER_CLASS[borderTone] : 'hover:border-border-strong',
          hasThickBorder && 'ring-[0.5px]',
        )
      "
    >
      <span class="flex size-8 shrink-0 items-center justify-center">
        <AgentMark
          v-if="selectedAgent"
          :agent-id="selectedAgent.id"
          :icon="selectedAgent.icon"
          :tone="selectedAgent.tone"
          :image-url="selectedAgent.imageUrl"
          :size="32"
        />
        <span
          v-else
          class="flex size-8 items-center justify-center rounded-md bg-surface-subtle"
        >
          <Icon :name="TYPE_ICON[type]" class="size-4 text-icon" />
        </span>
      </span>

      <span class="flex min-w-0 flex-1 flex-col">
        <span class="flex items-center gap-2">
          <span class="flex-1 truncate text-body font-medium">{{
            data.label
          }}</span>
          <WorkflowRunStatusBadge
            v-if="hasStatusBadge && stepStatus"
            :status="stepStatus"
          />
        </span>
        <span class="truncate text-caption text-muted-foreground">{{
          summary
        }}</span>
      </span>

      <span v-if="showIndicator" class="mr-0.5 flex shrink-0 items-center">
        <Spinner v-if="isRunning" class="size-3.5 text-agent" />
        <TooltipProvider v-else-if="isFailed">
          <Tooltip>
            <TooltipTrigger as-child>
              <span class="flex">
                <Icon
                  name="hugeicons:alert-circle"
                  class="size-4 text-status-danger"
                  role="img"
                  :aria-label="t('workflow.node.stepFailed')"
                />
              </span>
            </TooltipTrigger>
            <TooltipContent>{{ t('workflow.node.stepFailed') }}</TooltipContent>
          </Tooltip>
        </TooltipProvider>
        <TooltipProvider v-else-if="firstIssueMessage">
          <Tooltip>
            <TooltipTrigger as-child>
              <span class="flex">
                <Icon
                  name="hugeicons:alert-02"
                  class="size-4 text-status-danger"
                  role="img"
                  :aria-label="firstIssueMessage"
                />
              </span>
            </TooltipTrigger>
            <TooltipContent>{{ firstIssueMessage }}</TooltipContent>
          </Tooltip>
        </TooltipProvider>
      </span>
    </div>

    <template v-if="type === 'condition'">
      <Handle
        id="true"
        type="source"
        :position="Position.Bottom"
        :connectable="false"
        class="pointer-events-none opacity-0"
      />
      <Handle
        id="false"
        type="source"
        :position="Position.Bottom"
        :connectable="false"
        class="pointer-events-none opacity-0"
      />
    </template>
    <Handle
      v-else
      type="source"
      :position="Position.Bottom"
      :connectable="false"
      class="pointer-events-none opacity-0"
    />
  </div>
</template>
