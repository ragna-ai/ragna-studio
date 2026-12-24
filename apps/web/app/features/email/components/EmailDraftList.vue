<script setup lang="ts">
import { Spinner } from '~/components/ui/spinner';
import { useGetAllAgents } from '~/features/agent/composables/useAgentApi';
import EmailDraftListItem from '~/features/email/components/EmailDraftListItem.vue';
import EmailEmptyState from '~/features/email/components/EmailEmptyState.vue';
import { useDiscardEmailDraft } from '~/features/email/composables/useEmailDraftApi';
import type { EmailDraft } from '~/features/email/types';
import { usePersonalWorkspace } from '~/features/workspace/composables/usePersonalWorkspace';

// Props
const props = defineProps<{
  drafts: EmailDraft[];
  activeDraftId: string | null;
  activeThreadId: string | null;
  isLoading: boolean;
}>();

// Emits
const emit = defineEmits<{
  open: [EmailDraft];
}>();

// Composables
const { t } = useI18n();
const { mutate: discardDraft } = useDiscardEmailDraft();
// Email agents live in the private workspace.
const { personalWorkspaceId } = usePersonalWorkspace();
const { data: agentsData } = useGetAllAgents({}, personalWorkspaceId);

// Computed
const agentNameById = computed(
  () =>
    new Map(agentsData.value?.agents.map((agent) => [agent.id, agent.name])),
);

// Functions
function agentNameOf(draft: EmailDraft): string {
  const name = draft.agentId ? agentNameById.value.get(draft.agentId) : null;
  return name ?? t('email.draftsFolder.agentFallback');
}

function isActive(draft: EmailDraft): boolean {
  return (
    draft.id === props.activeDraftId ||
    (draft.threadId !== null && draft.threadId === props.activeThreadId)
  );
}
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col">
    <div v-if="props.isLoading" class="flex flex-1 items-center justify-center">
      <Spinner />
    </div>
    <EmailEmptyState
      v-else-if="props.drafts.length === 0"
      icon="hugeicons:file-edit"
      :title="t('email.draftsFolder.emptyTitle')"
      :description="t('email.draftsFolder.emptyDescription')"
    />
    <ul v-else class="min-h-0 flex-1 overflow-y-auto">
      <EmailDraftListItem
        v-for="draft in props.drafts"
        :key="draft.id"
        :draft="draft"
        :agent-name="agentNameOf(draft)"
        :is-active="isActive(draft)"
        @open="emit('open', draft)"
        @discard="discardDraft({ draftId: draft.id, threadId: draft.threadId })"
      />
    </ul>
  </div>
</template>
