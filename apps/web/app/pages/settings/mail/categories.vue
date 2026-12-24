<script setup lang="ts">
import EmailSettingsCategories from '~/features/email/components/EmailSettingsCategories.vue';
import EmailSettingsPageShell from '~/features/email/components/EmailSettingsPageShell.vue';

definePageMeta({ layout: 'settings' });

const { t } = useI18n();
useHead({ title: t('email.settings.categories.title') });
</script>

<template>
  <EmailSettingsPageShell
    :title="t('email.settings.categories.title')"
    :description="t('email.settings.categories.description')"
  >
    <EmailSettingsCategories />
  </EmailSettingsPageShell>
</template>
