<script setup lang="ts">
import SocialPostEditor from '~/features/social/components/SocialPostEditor.vue';
import { useGetSocialPost } from '~/features/social/composables/useSocialPostApi';

definePageMeta({
  validate: (route) => hasValidSocialPostId(route.params),
});

// Refs
const route = useRoute();
const postId = computed(() => route.params.postId as string);

// Composables
const { post, isError } = useGetSocialPost(postId);
const { t } = useI18n();

useHead({
  title: t('social.editor.title'),
});

// Computed
const crumbs = computed<PageCrumb[]>(() => [
  { label: t('social.list.title'), to: '/social' },
]);
</script>

<template>
  <SocialPostEditor v-if="post" :key="post.id" :post="post" />
  <PagePanel v-else :crumbs="crumbs">
    <p
      class="py-12 text-center text-sm"
      :class="isError ? 'text-destructive' : 'text-muted-foreground'"
    >
      {{ isError ? t('social.loadError.title') : t('social.editor.loading') }}
    </p>
  </PagePanel>
</template>
