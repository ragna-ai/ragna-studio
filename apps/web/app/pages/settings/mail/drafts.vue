<script setup lang="ts">
import EmailSettingsAutoDraftCategories from '~/features/email/components/EmailSettingsAutoDraftCategories.vue';
import EmailSettingsAutoDraftSenders from '~/features/email/components/EmailSettingsAutoDraftSenders.vue';
import EmailSettingsDefaultAgent from '~/features/email/components/EmailSettingsDefaultAgent.vue';
import EmailSettingsPageShell from '~/features/email/components/EmailSettingsPageShell.vue';

definePageMeta({ layout: 'settings' });

const { t } = useI18n();
useHead({ title: t('email.settings.drafts.title') });
</script>

<template>
  <EmailSettingsPageShell
    :title="t('email.settings.drafts.title')"
    :description="t('email.settings.drafts.description')"
  >
    <template #default="{ account }">
      <div class="flex flex-col gap-8">
        <EmailSettingsDefaultAgent :account="account" />
        <EmailSettingsAutoDraftCategories />
        <EmailSettingsAutoDraftSenders />
      </div>
    </template>
  </EmailSettingsPageShell>
</template>
