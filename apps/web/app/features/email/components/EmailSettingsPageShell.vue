<script setup lang="ts">
import EmailConnectPrompt from '~/features/email/components/EmailConnectPrompt.vue';
import EmailPrivateWorkspaceGate from '~/features/email/components/EmailPrivateWorkspaceGate.vue';
import { useGetEmailAccount } from '~/features/email/composables/useEmailAccountApi';
import type { EmailAccount } from '~/features/email/types';

interface EmailSettingsPageShellProps {
  title: string;
  description: string;
}

defineProps<EmailSettingsPageShellProps>();

defineSlots<{
  default(props: { account: EmailAccount }): unknown;
  actions?(): unknown;
}>();

const { data } = useGetEmailAccount();
const account = computed(() => data.value?.account ?? null);
</script>

<template>
  <EmailPrivateWorkspaceGate>
    <SettingsPage :title="title" :description="description">
      <template #actions>
        <slot v-if="account" name="actions" />
      </template>
      <slot v-if="account" :account="account" />
      <!-- Covers the whole panel, so the prompt centres in it and not below the title. -->
      <div v-else-if="data" class="absolute inset-0 flex">
        <EmailConnectPrompt heading-tag="h2" />
      </div>
    </SettingsPage>
  </EmailPrivateWorkspaceGate>
</template>
