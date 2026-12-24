<script setup lang="ts">
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '~/components/ui/select';
import { useGetAllAgents } from '~/features/agent/composables/useAgentApi';
import { useUpdateEmailAccountSettings } from '~/features/email/composables/useEmailAccountApi';
import type { EmailAccount } from '~/features/email/types';
import { usePersonalWorkspace } from '~/features/workspace/composables/usePersonalWorkspace';

// Props
const props = defineProps<{ account: EmailAccount }>();

// Composables
const { t } = useI18n();
const { personalWorkspaceId } = usePersonalWorkspace();
const { data: agentsData } = useGetAllAgents({}, personalWorkspaceId);
const { mutate: updateSettings } = useUpdateEmailAccountSettings();

// Computed
const agents = computed(() => agentsData.value?.agents ?? []);
const defaultAgentId = computed({
  get: () => props.account.defaultAgentId,
  set: (value) => updateSettings({ defaultAgentId: value }),
});
</script>

<template>
  <div class="space-y-2">
    <p class="text-sm font-medium">
      {{ t('email.settings.general.defaultAgent') }}
    </p>
    <p class="text-xs text-muted-foreground">
      {{ t('email.settings.general.defaultAgentHint') }}
    </p>
    <p
      v-if="!defaultAgentId"
      class="flex items-center gap-1.5 text-xs text-status-warn-fg"
    >
      <Icon name="hugeicons:alert-02" class="size-3.5 shrink-0" />
      {{ t('email.settings.general.defaultAgentMissingHint') }}
    </p>
    <Select v-model="defaultAgentId">
      <SelectTrigger class="w-full max-w-sm">
        <SelectValue
          :placeholder="t('email.settings.general.defaultAgentPlaceholder')"
        />
      </SelectTrigger>
      <SelectContent>
        <SelectItem v-for="agent in agents" :key="agent.id" :value="agent.id">
          {{ agent.name }}
        </SelectItem>
      </SelectContent>
    </Select>
  </div>
</template>
