<script setup lang="ts">
import SocialPostEditor from '~/features/social/components/SocialPostEditor.vue';

// Composables
const { t } = useI18n();

useHead({
  title: t('social.create.title'),
});
</script>

<template>
  <SocialPostEditor :post="null" />
</template>
