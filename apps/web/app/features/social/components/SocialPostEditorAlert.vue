<script setup lang="ts">
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from '~/components/ui/alert';
import { Button } from '~/components/ui/button';
import type { SocialPost } from '~/features/social/composables/useSocialPostApi';

// Props
interface Props {
  post: SocialPost | null;
  /** True once the connections are loaded and no LinkedIn account is active. */
  isLinkedInMissing: boolean;
}
const props = defineProps<Props>();

// Composables
const { t } = useI18n();

// Computed
const isPublished = computed(() => props.post?.status === 'published');
const isFailed = computed(() => props.post?.status === 'failed');
const isShown = computed(
  () => isPublished.value || isFailed.value || props.isLinkedInMissing,
);
</script>

<template>
  <Alert v-if="isShown" :variant="isFailed ? 'destructive' : 'default'">
    <Icon
      data-slot="alert-icon"
      :name="
        isFailed ? 'hugeicons:alert-circle' : 'hugeicons:information-circle'
      "
    />
    <template v-if="isPublished">
      <AlertTitle>{{ t('social.alert.published.title') }}</AlertTitle>
      <AlertDescription>{{
        t('social.alert.published.text')
      }}</AlertDescription>
      <AlertAction v-if="post?.externalUrl">
        <Button
          as="a"
          size="sm"
          variant="outline"
          :href="post.externalUrl"
          target="_blank"
          rel="noopener noreferrer"
          trailing-icon="hugeicons:link-square-02"
        >
          {{ t('social.alert.published.action') }}
        </Button>
      </AlertAction>
    </template>
    <template v-else-if="isFailed">
      <AlertTitle>{{ t('social.alert.failed.title') }}</AlertTitle>
      <AlertDescription>{{ post?.publishError }}</AlertDescription>
    </template>
    <template v-else>
      <AlertTitle>{{ t('social.linkedinHint.title') }}</AlertTitle>
      <AlertDescription>{{
        t('social.linkedinHint.message')
      }}</AlertDescription>
      <AlertAction>
        <Button as-child size="sm" variant="outline">
          <NuxtLinkLocale to="/settings/connections">
            {{ t('social.linkedinHint.connect') }}
          </NuxtLinkLocale>
        </Button>
      </AlertAction>
    </template>
  </Alert>
</template>
