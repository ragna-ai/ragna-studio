<script setup lang="ts">
import { Skeleton } from '~/components/ui/skeleton';
import { Spinner } from '~/components/ui/spinner';
import EmailDraftAgent from '~/features/email/components/EmailDraftAgent.vue';
import EmailDraftPanelHeader from '~/features/email/components/EmailDraftPanelHeader.vue';

// Props
const props = defineProps<{ agentId: string | null }>();

// Composables
const { t } = useI18n();
</script>

<template>
  <EmailDraftPanelHeader>
    <EmailDraftAgent :agent-id="props.agentId">
      <span class="min-w-0 truncate font-medium text-agent-text">
        {{ t('email.draft.panel.agentDrafting') }}
      </span>
    </EmailDraftAgent>
    <template #status>
      <Spinner class="size-3.5 text-agent" />
    </template>
  </EmailDraftPanelHeader>
  <div class="flex flex-col gap-3 p-4">
    <Skeleton class="h-3 w-full rounded-sm" />
    <Skeleton class="h-3 w-23/25 rounded-sm" />
    <Skeleton class="h-3 w-16/25 rounded-sm" />
  </div>
  <p
    class="flex h-12 shrink-0 items-center border-t px-4 text-small text-muted-foreground"
  >
    {{ t('email.draft.trigger.reviewNote') }}
  </p>
</template>
