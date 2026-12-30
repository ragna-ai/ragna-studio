<script setup lang="ts">
import SocialPostMediaThumbnail from '~/features/social/components/SocialPostMediaThumbnail.vue';
import {
  SOCIAL_POST_STATUS_TONE,
  usePrefetchSocialPost,
} from '~/features/social/composables/useSocialPostApi';
import type { SocialPost } from '~/features/social/composables/useSocialPostApi';

interface Props {
  posts: SocialPost[];
  isLoading: boolean;
}

interface PostTextLines {
  first: string;
  second: string;
}

defineProps<Props>();

const emit = defineEmits<{
  (e: 'delete-post', post: SocialPost): void;
}>();

const { t } = useI18n();
const prefetchSocialPost = usePrefetchSocialPost();
const { formatShortDate } = useDateTimeFormat();

function postPath(post: SocialPost): string {
  return `/social/${post.id}`;
}

function textLinesOf(post: SocialPost): PostTextLines {
  const [first = '', second = ''] = post.content
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  return { first, second };
}

function dateLabelOf(post: SocialPost): string {
  if (post.status === 'published' && post.publishedAt) {
    return t('social.date.published', {
      date: formatShortDate(post.publishedAt),
    });
  }
  return t('social.date.created', { date: formatShortDate(post.createdAt) });
}

function canDelete(post: SocialPost): boolean {
  return post.status !== 'publishing';
}
</script>

<template>
  <ListTable>
    <TableHeader>
      <TableRow class="hover:bg-transparent">
        <TableHead>{{ t('social.list.table.post') }}</TableHead>
        <TableHead class="w-35">{{ t('social.list.table.source') }}</TableHead>
        <TableHead class="w-35">{{ t('social.list.table.status') }}</TableHead>
        <TableHead class="w-40">{{ t('social.list.table.date') }}</TableHead>
        <TableHead class="w-10">
          <span class="sr-only">{{ t('common.actions') }}</span>
        </TableHead>
      </TableRow>
    </TableHeader>
    <TableBody>
      <ListSkeletonRows
        v-if="isLoading"
        :columns="['title', 'bar', 'bar', 'bar', 'none']"
        tall
      />
      <template v-else>
        <TableRow v-for="post in posts" :key="post.id" class="h-14">
          <TableCell>
            <ListTitleCell
              :title="textLinesOf(post).first || t('social.list.emptyContent')"
              :description="textLinesOf(post).second"
              :to="postPath(post)"
              :prefetch="() => prefetchSocialPost(post.id)"
              :class="{ '*:*:text-muted-foreground': !post.content }"
            >
              <template #lead>
                <SocialPostMediaThumbnail
                  v-if="post.media[0]"
                  size="sm"
                  kind="image"
                  :media="post.media[0]"
                />
                <SocialPostMediaThumbnail v-else size="sm" kind="empty" />
              </template>
            </ListTitleCell>
          </TableCell>
          <TableCell>
            <span class="flex items-center gap-2 text-small">
              <template v-if="post.source === 'agent'">
                <Icon name="hugeicons:robotic" class="size-4 text-agent" />
                {{ t('social.source.agent') }}
              </template>
              <template v-else>
                <Icon
                  name="hugeicons:pencil-edit-02"
                  class="size-4 text-icon"
                />
                {{ t('social.source.user') }}
              </template>
            </span>
          </TableCell>
          <TableCell>
            <Status
              :tone="SOCIAL_POST_STATUS_TONE[post.status]"
              :label="t(`social.status.${post.status}`)"
            />
          </TableCell>
          <TableCell class="text-small text-muted-foreground">
            {{ dateLabelOf(post) }}
          </TableCell>
          <TableCell>
            <ListRowActions>
              <DropdownMenuItem as-child>
                <NuxtLinkLocale :to="postPath(post)">
                  <Icon name="hugeicons:view" />
                  {{ t('social.menu.open') }}
                </NuxtLinkLocale>
              </DropdownMenuItem>
              <DropdownMenuItem
                v-if="post.status === 'published' && post.externalUrl"
                as-child
              >
                <a :href="post.externalUrl" target="_blank" rel="noopener">
                  <Icon name="hugeicons:link-square-02" />
                  {{ t('social.menu.viewOnLinkedIn') }}
                </a>
              </DropdownMenuItem>
              <template v-if="canDelete(post)">
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  variant="destructive"
                  @click="emit('delete-post', post)"
                >
                  <Icon name="hugeicons:delete-02" />
                  {{ t('social.menu.delete') }}
                </DropdownMenuItem>
              </template>
            </ListRowActions>
          </TableCell>
        </TableRow>
      </template>
    </TableBody>
  </ListTable>
</template>
