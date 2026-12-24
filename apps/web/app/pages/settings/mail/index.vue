<script setup lang="ts">
import EmailSettingsMailbox from '~/features/email/components/EmailSettingsMailbox.vue';
import EmailSettingsPageShell from '~/features/email/components/EmailSettingsPageShell.vue';

definePageMeta({ layout: 'settings' });

const { t } = useI18n();
useHead({ title: t('email.settings.mailbox.title') });
</script>

<template>
  <EmailSettingsPageShell
    :title="t('email.settings.mailbox.title')"
    :description="t('email.settings.mailbox.description')"
  >
    <template #default="{ account }">
      <EmailSettingsMailbox :account="account" />
    </template>
  </EmailSettingsPageShell>
</template>
