<script setup lang="ts">
import { Button } from '~/components/ui/button';
import {
  MAILBOX_DISPLAY_NAME,
  useEmailConnectFlow,
} from '~/features/email/composables/useEmailConnectFlow';
import type { EmailIntegrationId } from '~/features/email/types';

// Props
const props = defineProps<{ integrationId: EmailIntegrationId }>();

// Composables
const { t } = useI18n();
const { startReconnect, isRelinking } = useEmailConnectFlow();

// Computed
const provider = computed(() => MAILBOX_DISPLAY_NAME[props.integrationId]);
</script>

<template>
  <Banner variant="warning">
    {{ t('email.sync.reconnectBanner', { provider }) }}
    <template #action>
      <!-- The banner's gap is 8; the button sits 12 from the text. -->
      <Button
        type="button"
        variant="outline"
        size="sm"
        class="ml-1"
        :loading="isRelinking"
        @click="startReconnect(props.integrationId, '/mail')"
      >
        {{ t('email.settings.general.reconnect', { provider }) }}
      </Button>
    </template>
  </Banner>
</template>
