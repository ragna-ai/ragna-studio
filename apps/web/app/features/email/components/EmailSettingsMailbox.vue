<script setup lang="ts">
import { Alert, AlertTitle } from '~/components/ui/alert';
import { Button } from '~/components/ui/button';
import { useDisconnectEmailAccount } from '~/features/email/composables/useEmailAccountApi';
import {
  MAILBOX_DISPLAY_NAME,
  useEmailConnectFlow,
} from '~/features/email/composables/useEmailConnectFlow';
import { useEmailSyncStatus } from '~/features/email/composables/useEmailSyncStatus';
import type { EmailAccount } from '~/features/email/types';

// Props
const props = defineProps<{ account: EmailAccount }>();

// Composables
const { t } = useI18n();
const { confirm } = useConfirmDialog();
const { mutate: disconnect, isPending: isDisconnecting } =
  useDisconnectEmailAccount();
const { startReconnect, isRelinking } = useEmailConnectFlow();
const status = useEmailSyncStatus(
  () => props.account.syncState,
  () => props.account.lastSyncedAt,
);

// Computed
const needsReconnect = computed(
  () => props.account.syncState === 'reauth_required',
);
const providerIcon = computed(() =>
  props.account.integrationId === 'outlook-mail'
    ? 'logos:microsoft-icon'
    : 'logos:google-icon',
);
const provider = computed(
  () => MAILBOX_DISPLAY_NAME[props.account.integrationId],
);

// Functions
async function handleDisconnect() {
  const confirmed = await confirm({
    title: t('email.settings.general.disconnectConfirmTitle'),
    message: t('email.settings.general.disconnectConfirmMessage', {
      provider: provider.value,
    }),
    confirmLabel: t('email.settings.general.disconnectConfirmLabel'),
    cancelLabel: t('common.cancel'),
    variant: 'destructive',
  });
  if (!confirmed) return;
  disconnect();
}

// EmailClient.vue is the one place that finishes the reconnect on return (MAIL_RECONNECT_CALLBACK_PARAM).
function handleReconnect() {
  startReconnect(props.account.integrationId, '/mail');
}
</script>

<template>
  <div>
    <div class="flex items-center gap-4">
      <div class="min-w-0 flex-1">
        <div class="flex items-center gap-2">
          <Icon :name="providerIcon" class="size-4 shrink-0" />
          <p class="truncate text-body font-medium">
            {{ props.account.email }}
          </p>
          <span class="shrink-0 text-small text-muted-foreground">
            {{ provider }}
          </span>
        </div>
        <p
          v-if="!needsReconnect"
          class="mt-1 flex items-center gap-2 pl-6 text-caption"
          :class="status.icon ? 'text-foreground' : 'text-muted-foreground'"
        >
          <Icon
            v-if="status.icon"
            :name="status.icon"
            class="size-3.5 shrink-0"
            :class="status.iconClass"
          />
          {{ status.label }}
        </p>
      </div>
      <div class="flex shrink-0 items-center gap-2">
        <Button
          type="button"
          :variant="needsReconnect ? 'ghost' : 'outline'"
          :loading="isDisconnecting"
          @click="handleDisconnect"
        >
          {{ t('email.settings.general.disconnect') }}
        </Button>
        <Button
          v-if="needsReconnect"
          type="button"
          :loading="isRelinking"
          @click="handleReconnect"
        >
          {{ t('email.settings.general.reconnect', { provider }) }}
        </Button>
      </div>
    </div>
    <Alert v-if="needsReconnect" variant="warning" class="mt-3">
      <Icon name="hugeicons:alert-02" data-slot="alert-icon" />
      <!-- The longer translations need a second line. -->
      <AlertTitle class="line-clamp-none">
        {{ t('email.settings.general.reconnectHint', { provider }) }}
      </AlertTitle>
    </Alert>
  </div>
</template>
