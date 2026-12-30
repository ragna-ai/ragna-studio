<script setup lang="ts">
import EmailClient from '~/features/email/components/EmailClient.vue';
import EmailPagePanel from '~/features/email/components/EmailPagePanel.vue';

// Two segments, so it never collides with `mail/[[threadId]].vue`.
definePageMeta({
  validate: (route) => hasValidEmailDraftId(route.params),
});

const route = useRoute();
const draftId = computed(() => route.params.draftId as string);

const { t } = useI18n();

useHead({
  title: t('email.pageTitle'),
});
</script>

<template>
  <EmailPagePanel>
    <EmailClient :draft-id="draftId" />
  </EmailPagePanel>
</template>
