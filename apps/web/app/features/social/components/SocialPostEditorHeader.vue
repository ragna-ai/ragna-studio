<script setup lang="ts">
import { Button } from '~/components/ui/button';
import Status from '~/components/status/Status.vue';
import { SOCIAL_POST_STATUS_TONE } from '~/features/social/composables/useSocialPostApi';
import type { SocialPost } from '~/features/social/composables/useSocialPostApi';

// Props
interface Props {
  /** Null while the post is not created yet. */
  post: SocialPost | null;
  canPublish: boolean;
  isPublishing: boolean;
  /** Who the post goes out as, shown next to the publish date. */
  accountName: string;
}
const props = defineProps<Props>();

// Emits
const emit = defineEmits<{
  publish: [];
}>();

// Composables
const { t } = useI18n();
const { formatShortDateTime } = useDateTimeFormat();

// Computed
const isFailed = computed(() => props.post?.status === 'failed');
const isPublished = computed(() => props.post?.status === 'published');
const publishedAsLabel = computed(() => {
  if (!props.post?.publishedAt) {
    return '';
  }
  return t('social.editor.publishedAs', {
    date: formatShortDateTime(props.post.publishedAt),
    account: props.accountName,
  });
});
</script>

<template>
  <div class="flex h-8 items-center justify-between gap-3">
    <div v-if="post" class="flex min-w-0 items-center gap-3">
      <Status
        :tone="SOCIAL_POST_STATUS_TONE[post.status]"
        :label="t(`social.status.${post.status}`)"
      />
      <span
        v-if="isPublished"
        class="truncate text-small text-muted-foreground"
      >
        {{ publishedAsLabel }}
      </span>
      <span
        v-else-if="post.source === 'agent'"
        class="flex items-center gap-1.5 text-small text-agent-text"
      >
        <Icon name="hugeicons:robotic" class="size-3.5 text-agent" />
        {{ t('social.editor.draftedByAgent') }}
      </span>
    </div>
    <div v-else />

    <div v-if="!isPublished" class="flex shrink-0 items-center gap-3">
      <Button
        :leading-icon="isFailed ? 'hugeicons:refresh' : 'hugeicons:linkedin-01'"
        :loading="isPublishing"
        :disabled="isPublishing || !canPublish"
        @click="emit('publish')"
      >
        {{
          isPublishing
            ? t('social.publishing')
            : isFailed
              ? t('social.tryAgain')
              : t('social.publish')
        }}
      </Button>
    </div>
  </div>
</template>
