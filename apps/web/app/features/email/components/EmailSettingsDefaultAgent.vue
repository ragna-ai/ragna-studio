<script setup lang="ts">
import { Alert, AlertTitle } from '~/components/ui/alert';
import { Label } from '~/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '~/components/ui/select';
import AgentMark from '~/features/agent/components/AgentMark.vue';
import { useGetAllAgents } from '~/features/agent/composables/useAgentApi';
import { useUpdateEmailAccountSettings } from '~/features/email/composables/useEmailAccountApi';
import type { EmailAccount } from '~/features/email/types';
import { usePersonalWorkspace } from '~/features/workspace/composables/usePersonalWorkspace';

// Props
const props = defineProps<{ account: EmailAccount }>();

// Composables
const { t } = useI18n();
const selectId = useId();
// Email agents live in the private workspace.
const { personalWorkspaceId } = usePersonalWorkspace();
const { data: agentsData } = useGetAllAgents({}, personalWorkspaceId);
const { mutate: updateSettings } = useUpdateEmailAccountSettings();

// Computed
const agents = computed(() => agentsData.value?.agents ?? []);
const chosenAgent = computed(() =>
  agents.value.find((agent) => agent.id === props.account.defaultAgentId),
);
/** A stored agent only counts as gone once the list has loaded. */
const isAgentMissing = computed(
  () =>
    !props.account.defaultAgentId || (!!agentsData.value && !chosenAgent.value),
);
const selectedAgentId = computed({
  get: () => (isAgentMissing.value ? '' : (props.account.defaultAgentId ?? '')),
  set: (agentId) => updateSettings({ defaultAgentId: agentId }),
});
</script>

<template>
  <div>
    <Label :for="selectId" class="text-small font-medium">
      {{ t('email.settings.drafts.agent.label') }}
    </Label>
    <Select v-model="selectedAgentId">
      <SelectTrigger :id="selectId" class="mt-1.5 w-80 max-w-full">
        <span class="flex min-w-0 flex-1 items-center gap-2">
          <AgentMark
            v-if="chosenAgent"
            :agent-id="chosenAgent.id"
            :icon="chosenAgent.icon"
            :tone="chosenAgent.tone"
            :image-url="chosenAgent.imageUrl"
            :size="20"
          />
          <SelectValue
            class="truncate"
            :placeholder="t('email.settings.drafts.agent.placeholder')"
          />
        </span>
      </SelectTrigger>
      <SelectContent>
        <SelectItem
          v-for="agent in agents"
          :key="agent.id"
          :value="agent.id"
          class="*:[span]:last:gap-2"
        >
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
    <Alert v-if="isAgentMissing" variant="warning" class="mt-2">
      <Icon name="hugeicons:alert-02" data-slot="alert-icon" />
      <!-- The longer translations need a second line. -->
      <AlertTitle class="line-clamp-none">
        {{ t('email.settings.drafts.agent.missing') }}
      </AlertTitle>
    </Alert>
    <p v-else class="mt-1.5 text-caption text-muted-foreground">
      {{ t('email.settings.drafts.agent.hint') }}
    </p>
  </div>
</template>
