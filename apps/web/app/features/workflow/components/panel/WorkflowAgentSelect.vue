<script setup lang="ts">
import AgentMark from '~/features/agent/components/AgentMark.vue';
import { useGetAllAgents } from '~/features/agent/composables/useAgentApi';
import WorkflowFieldError from '~/features/workflow/components/WorkflowFieldError.vue';
import { findFieldIssue } from '~/features/workflow/lib/validate-draft';
import type { WorkflowFieldIssue } from '~/features/workflow/types/validation';

// Imports

interface Props {
  /** The issue field name, e.g. `agentId` or `members.0.agentId`. */
  field: string;
  issues: readonly WorkflowFieldIssue[];
}

// Props
defineProps<Props>();

// Refs
const agentId = defineModel<string>({ required: true });

// Composables
const { data: agentsData, isLoading: isLoadingAgents } = useGetAllAgents();
const { t } = useI18n();

// Computed
const agents = computed(() => agentsData.value?.agents ?? []);
</script>

<template>
  <div>
    <Select v-model="agentId">
      <SelectTrigger
        class="w-full"
        :aria-invalid="!!findFieldIssue(issues, field)"
      >
        <SelectValue :placeholder="t('workflow.agentPicker.placeholder')" />
      </SelectTrigger>
      <SelectContent>
        <SelectItem v-for="agent in agents" :key="agent.id" :value="agent.id">
          <AgentMark
            :agent-id="agent.id"
            :icon="agent.icon"
            :tone="agent.tone"
            :image-url="agent.imageUrl"
            :size="20"
          />
          {{ agent.name }}
        </SelectItem>
      </SelectContent>
    </Select>
    <p v-if="isLoadingAgents" class="mt-1 text-caption text-muted-foreground">
      {{ t('workflow.agentPicker.loading') }}
    </p>
    <WorkflowFieldError :issues="issues" :field="field" />
  </div>
</template>
