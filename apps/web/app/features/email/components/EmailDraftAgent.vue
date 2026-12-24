<script setup lang="ts">
import AgentMark from '~/features/agent/components/AgentMark.vue';
import { useGetAllAgents } from '~/features/agent/composables/useAgentApi';
import { usePersonalWorkspace } from '~/features/workspace/composables/usePersonalWorkspace';

// Props
const props = defineProps<{ agentId: string | null }>();

// Composables
const { t } = useI18n();
// Email agents live in the private workspace.
const { personalWorkspaceId } = usePersonalWorkspace();
const { data: agentsData } = useGetAllAgents({}, personalWorkspaceId);

// Computed
const agent = computed(() =>
  agentsData.value?.agents.find((candidate) => candidate.id === props.agentId),
);
</script>

<template>
  <AgentMark
    :agent-id="agent?.id"
    :icon="agent?.icon"
    :tone="agent?.tone"
    :image-url="agent?.imageUrl"
    :size="20"
  />
  <span class="flex min-w-0 items-center gap-1">
    <!-- Gives way long before the text after it does. -->
    <span class="min-w-0 shrink-9999 truncate font-medium">
      {{ agent?.name ?? t('email.draftsFolder.agentFallback') }}
    </span>
    <slot />
  </span>
</template>
