<script setup lang="ts">
import EmailClient from '~/features/email/components/EmailClient.vue';
import EmailPagePanel from '~/features/email/components/EmailPagePanel.vue';

// `key: false`: Nuxt keys pages by interpolated path, so each thread would remount the list.
definePageMeta({
  key: false,
  validate: (route) => hasValidOptionalEmailThreadId(route.params),
});

const route = useRoute();
const threadId = computed(() => route.params.threadId as string | undefined);

const { t } = useI18n();

useHead({
  title: t('email.pageTitle'),
});
</script>

<template>
  <EmailPagePanel>
    <EmailClient :thread-id="threadId" />
  </EmailPagePanel>
</template>
