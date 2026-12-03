<script setup lang="ts">
import { NuxtLinkLocale } from '#components';
import { useGetAllAgents } from '~/features/agent/composables/useAgentApi';
import { getAgentToolIcon } from '~/features/agent/lib/agent-tool-icons';
import { humanizeToolName } from '~/features/workflow/lib/format-trace';

// Imports

interface Props {
  agentId: string;
}

interface ToolChip {
  toolId: string;
  icon: string;
  name: string;
}

// Props
const props = defineProps<Props>();

// Composables
const { data: agentsData } = useGetAllAgents();
const { t, te } = useI18n();
const labelId = useId();

// Computed
const agent = computed(() =>
  agentsData.value?.agents.find((item) => item.id === props.agentId),
);
const tools = computed<ToolChip[]>(() =>
  (agent.value?.toolGrants ?? []).flatMap((grant) => {
    const icon = getAgentToolIcon(grant.id);
    if (!icon) return [];
    const key = `agent.tool.${grant.id}.label`;
    return [
      {
        toolId: grant.id,
        icon,
        name: te(key) ? t(key) : humanizeToolName(grant.id),
      },
    ];
  }),
);
</script>

<template>
  <div v-if="agent" class="flex flex-col gap-2">
    <Label :id="labelId" class="text-small">{{
      t('workflow.agentTools.label')
    }}</Label>
    <ul :aria-labelledby="labelId" class="flex flex-wrap items-center gap-1.5">
      <li
        v-for="tool in tools"
        :key="tool.toolId"
        class="inline-flex h-7 items-center gap-1.5 rounded-full bg-chip pr-2.5 pl-2 text-small"
      >
        <Icon :name="tool.icon" class="size-3.5 text-icon" />
        {{ tool.name }}
      </li>
      <li v-if="tools.length === 0" class="text-small text-muted-foreground">
        {{ t('workflow.agentTools.none') }}
      </li>
      <li>
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger as-child>
              <Button
                :as="NuxtLinkLocale"
                :to="`/agent/${agent.id}`"
                variant="ghost"
                size="icon-sm"
                leading-icon="hugeicons:settings-01"
                :aria-label="t('workflow.agentTools.edit')"
              />
            </TooltipTrigger>
            <TooltipContent>{{ t('workflow.agentTools.edit') }}</TooltipContent>
          </Tooltip>
        </TooltipProvider>
      </li>
    </ul>
  </div>
</template>
