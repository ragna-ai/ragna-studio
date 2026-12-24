<script setup lang="ts">
import { Button } from '~/components/ui/button';
import { Spinner } from '~/components/ui/spinner';
import EmailEmptyState from '~/features/email/components/EmailEmptyState.vue';
import { useEmailConnectFlow } from '~/features/email/composables/useEmailConnectFlow';
import type { EmailIntegrationId } from '~/features/email/types';

// The state before a mailbox is connected, in mail and in the mail settings.

// Props
const props = withDefaults(defineProps<{ headingTag?: 'h1' | 'h2' }>(), {
  headingTag: 'h1',
});

// Composables
const { t } = useI18n();
const { startConnect, isLinking, isFinishingConnect } = useEmailConnectFlow();

const clickedIntegrationId = ref<EmailIntegrationId | null>(null);

function handleConnect(integrationId: EmailIntegrationId) {
  clickedIntegrationId.value = integrationId;
  startConnect(integrationId, '/mail');
}
</script>

<template>
  <EmailEmptyState
    class="max-w-md"
    icon="hugeicons:mail-01"
    :heading-tag="props.headingTag"
    :title="t('email.connect.title')"
    :description="t('email.connect.description')"
  >
    <template #actions>
      <div
        v-if="isFinishingConnect"
        class="flex items-center gap-2 text-muted-foreground"
      >
        <Spinner />
        {{ t('email.connect.connecting') }}
      </div>
      <div v-else class="flex gap-2">
        <Button
          type="button"
          :disabled="isLinking"
          :loading="isLinking && clickedIntegrationId === 'gmail'"
          @click="handleConnect('gmail')"
        >
          <template #leading>
            <Icon name="logos:google-icon" class="size-4" />
          </template>
          {{ t('email.connect.gmailCta') }}
        </Button>
        <Button
          type="button"
          variant="outline"
          :disabled="isLinking"
          :loading="isLinking && clickedIntegrationId === 'outlook-mail'"
          @click="handleConnect('outlook-mail')"
        >
          <template #leading>
            <Icon name="logos:microsoft-icon" class="size-4" />
          </template>
          {{ t('email.connect.microsoftCta') }}
        </Button>
      </div>
    </template>
  </EmailEmptyState>
</template>
