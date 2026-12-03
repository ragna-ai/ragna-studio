<script setup lang="ts">
import type { WorkflowNode, WorkflowNodeType } from '@repo/workflow';
import AgentMark from '~/features/agent/components/AgentMark.vue';
import { useGetAllAgents } from '~/features/agent/composables/useAgentApi';

// Imports

interface Props {
  node: WorkflowNode;
}

// Props
const props = defineProps<Props>();

const NODE_ICONS: Record<WorkflowNodeType, string> = {
  trigger: 'play',
  agent: 'robotic',
  condition: 'git-branch',
  transform: 'shuffle',
  team: 'user-group',
  tool: 'wrench-01',
};

// Composables
const { data: agentsData } = useGetAllAgents();

// Computed
const agent = computed(() => {
  const config = props.node.data.config;
  if (props.node.type !== 'agent' || !('agentId' in config)) {
    return undefined;
  }
  return agentsData.value?.agents.find(({ id }) => id === config.agentId);
});

const isScheduleTrigger = computed(
  () =>
    props.node.type === 'trigger' &&
    'kind' in props.node.data.config &&
    props.node.data.config.kind === 'schedule',
);
const iconName = computed(() =>
  isScheduleTrigger.value ? 'clock-01' : NODE_ICONS[props.node.type],
);
</script>

<template>
  <AgentMark
    v-if="node.type === 'agent' && agent"
    :agent-id="agent.id"
    :icon="agent.icon"
    :tone="agent.tone"
    :image-url="agent.imageUrl"
  />
  <span
    v-else
    class="flex size-7 shrink-0 items-center justify-center rounded-md"
    :class="
      node.type === 'trigger'
        ? 'bg-foreground text-background'
        : 'bg-chip text-icon'
    "
    aria-hidden="true"
  >
    <Icon :name="`hugeicons:${iconName}`" class="size-4" />
  </span>
</template>
