<script setup lang="ts">
import { Button } from '~/components/ui/button';
import { Label } from '~/components/ui/label';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '~/components/ui/popover';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '~/components/ui/select';
import AgentMark from '~/features/agent/components/AgentMark.vue';
import { useGetAllAgents } from '~/features/agent/composables/useAgentApi';
import { useTriggerEmailDraft } from '~/features/email/composables/useEmailDraftApi';
import { usePersonalWorkspace } from '~/features/workspace/composables/usePersonalWorkspace';

// Lists private workspace agents only, where email automation runs.
const props = defineProps<{
  threadId: string;
  replyToMessageId: string;
  defaultAgentId: string | null;
}>();

// Composables
const { t } = useI18n();
const { personalWorkspaceId } = usePersonalWorkspace();
const { data: agentsData } = useGetAllAgents({}, personalWorkspaceId);
const { mutate: triggerDraft, isPending } = useTriggerEmailDraft();

// Refs
const agentSelectId = useId();
const open = ref(false);
const selectedAgentId = ref<string | null>(props.defaultAgentId);

// Computed
const agents = computed(() => agentsData.value?.agents ?? []);
const selectedAgent = computed(() =>
  agents.value.find((agent) => agent.id === selectedAgentId.value),
);

watch(
  () => props.defaultAgentId,
  (value) => {
    if (!selectedAgentId.value) selectedAgentId.value = value;
  },
);

// Functions
function handleGenerate() {
  triggerDraft(
    {
      threadId: props.threadId,
      replyToMessageId: props.replyToMessageId,
      agentId: selectedAgentId.value ?? undefined,
    },
    { onSuccess: () => (open.value = false) },
  );
}
</script>

<template>
  <Popover v-model:open="open">
    <PopoverTrigger as-child>
      <Button leading-icon="hugeicons:sparkles" size="sm">
        {{ t('email.draft.trigger.button') }}
      </Button>
    </PopoverTrigger>
    <PopoverContent class="flex flex-col gap-3" align="start" :side-offset="6">
      <p class="text-small font-medium">
        {{ t('email.draft.trigger.title') }}
      </p>
      <div class="flex flex-col gap-1.5">
        <Label
          :for="agentSelectId"
          class="text-small font-normal text-muted-foreground"
        >
          {{ t('email.draft.trigger.agentLabel') }}
        </Label>
        <Select v-model="selectedAgentId">
          <SelectTrigger :id="agentSelectId" class="w-full">
            <span class="flex min-w-0 flex-1 items-center gap-2">
              <AgentMark
                v-if="selectedAgent"
                :agent-id="selectedAgent.id"
                :icon="selectedAgent.icon"
                :tone="selectedAgent.tone"
                :image-url="selectedAgent.imageUrl"
                :size="20"
              />
              <SelectValue
                :placeholder="t('email.draft.trigger.agentPlaceholder')"
              />
            </span>
          </SelectTrigger>
          <SelectContent>
            <SelectItem
              v-for="agent in agents"
              :key="agent.id"
              :value="agent.id"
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
      </div>
      <p class="text-caption text-muted-foreground">
        {{ t('email.draft.trigger.reviewNote') }}
      </p>
      <Button
        :loading="isPending"
        class="w-full"
        size="sm"
        :disabled="!selectedAgentId || isPending"
        @click="handleGenerate"
      >
        {{ t('email.draft.trigger.generate') }}
      </Button>
    </PopoverContent>
  </Popover>
</template>
