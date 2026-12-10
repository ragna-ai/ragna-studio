<script setup lang="ts">
// Imports
import { useResizeObserver } from '@vueuse/core';
import { Avatar, AvatarFallback } from '~/components/ui/avatar';
import { Button } from '~/components/ui/button';
import { Card } from '~/components/ui/card';
import type {
  SocialPostConnection,
  SocialPostMedia,
} from '~/features/social/composables/useSocialPostApi';

interface MediaTile {
  media: SocialPostMedia;
  tileClass: string;
  hiddenCount: number;
}

interface PreviewAction {
  icon: `hugeicons:${string}`;
  labelKey: string;
}

const MAX_VISIBLE_IMAGES = 5;

const PREVIEW_ACTIONS: readonly PreviewAction[] = [
  { icon: 'hugeicons:thumbs-up', labelKey: 'social.preview.like' },
  { icon: 'hugeicons:comment-01', labelKey: 'social.preview.comment' },
  { icon: 'hugeicons:repeat', labelKey: 'social.preview.repost' },
  { icon: 'hugeicons:sent', labelKey: 'social.preview.send' },
];

// Props
const props = defineProps<{
  content: string;
  media: SocialPostMedia[];
  account: SocialPostConnection | null;
  publishedAt: string | null;
}>();

// Refs
const contentElement = useTemplateRef<HTMLElement>('contentElement');
const isContentCut = ref(false);
const isExpanded = ref(false);

// Composables
const { t } = useI18n();
const { formatRelative } = useDateTimeFormat();

// Computed
const accountLabel = computed(
  () => props.account?.displayName ?? props.account?.externalEmail ?? null,
);
const accountInitials = computed(() =>
  (accountLabel.value ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word.charAt(0).toUpperCase())
    .join(''),
);
const timeLabel = computed(() =>
  props.publishedAt
    ? formatRelative(props.publishedAt)
    : t('social.preview.now'),
);
const hasContent = computed(() => props.content.trim().length > 0);
const mediaTiles = computed(() => buildMediaTiles(props.media));

// Functions
function buildMediaTiles(media: SocialPostMedia[]): MediaTile[] {
  const visible = media.slice(0, MAX_VISIBLE_IMAGES);
  const hiddenCount = media.length - visible.length;
  return visible.map((item, index) => ({
    media: item,
    tileClass: tileClassFor(media.length, index),
    hiddenCount: index === visible.length - 1 ? hiddenCount : 0,
  }));
}

/** Layout on a 6-column grid: a large 3:2 tile on top for 3 and 4 images. */
function tileClassFor(imageCount: number, index: number): string {
  if (imageCount === 2) return 'col-span-3 aspect-square';
  if (imageCount <= 4 && index === 0) return 'col-span-6 aspect-3/2';
  if (imageCount === 3) return 'col-span-3 aspect-square';
  if (imageCount === 4) return 'col-span-2 aspect-square';
  return index < 2 ? 'col-span-3 aspect-square' : 'col-span-2 aspect-square';
}

/** Measured only while collapsed: an expanded text never overflows. */
function detectCutContent() {
  const element = contentElement.value;
  if (!element || isExpanded.value) {
    return;
  }
  isContentCut.value = element.scrollHeight > element.clientHeight;
}

// Hooks
useResizeObserver(contentElement, detectCutContent);
watch(
  () => props.content,
  () => nextTick(detectCutContent),
  { flush: 'post' },
);
</script>

<template>
  <Card class="w-138 gap-0 overflow-hidden rounded-md p-0 shadow-none">
    <div class="flex items-center gap-2 px-3 pt-3 pb-2">
      <Avatar class="size-12">
        <AvatarFallback>
          <template v-if="accountLabel">{{ accountInitials }}</template>
          <Icon v-else name="hugeicons:user" class="size-5" />
        </AvatarFallback>
      </Avatar>
      <div class="flex min-w-0 flex-col">
        <span
          v-if="accountLabel"
          class="truncate text-body font-medium text-foreground"
        >
          {{ accountLabel }}
        </span>
        <span
          v-else
          class="truncate text-body font-medium text-muted-foreground"
        >
          {{ t('social.preview.accountPlaceholder') }}
        </span>
        <span class="text-caption text-muted-foreground">{{ timeLabel }}</span>
      </div>
    </div>

    <div class="px-3 pt-1 pb-2">
      <p v-if="!hasContent" class="text-body text-muted-foreground">
        {{ t('social.preview.empty') }}
      </p>
      <div v-else class="relative">
        <p
          ref="contentElement"
          :class="[
            'text-body wrap-anywhere whitespace-pre-wrap text-foreground',
            { 'line-clamp-3': !isExpanded },
          ]"
        >
          {{ content }}
        </p>
        <span
          v-if="isContentCut && !isExpanded"
          class="absolute right-0 bottom-0 bg-card"
        >
          <Button
            variant="link"
            class="h-auto p-0 text-body font-normal text-muted-foreground hover:text-foreground"
            @click="isExpanded = true"
          >
            {{ t('social.preview.more') }}
          </Button>
        </span>
        <Button
          v-if="isContentCut && isExpanded"
          variant="link"
          class="h-auto p-0 text-body font-normal text-muted-foreground hover:text-foreground"
          @click="isExpanded = false"
        >
          {{ t('social.preview.less') }}
        </Button>
      </div>
    </div>

    <div v-if="mediaTiles.length === 1 && mediaTiles[0]">
      <img
        :src="mediaTiles[0].media.imageUrl"
        :alt="mediaTiles[0].media.altText ?? ''"
        class="h-auto max-h-172.5 min-h-72 w-full object-cover"
      />
    </div>
    <div v-else-if="mediaTiles.length > 1" class="grid grid-cols-6 gap-0.5">
      <div
        v-for="tile in mediaTiles"
        :key="tile.media.id"
        :class="['relative overflow-hidden', tile.tileClass]"
      >
        <img
          :src="tile.media.imageUrl"
          :alt="tile.media.altText ?? ''"
          class="size-full object-cover"
        />
        <div
          v-if="tile.hiddenCount > 0"
          class="absolute inset-0 flex items-center justify-center bg-overlay text-title text-primary-foreground"
        >
          +{{ tile.hiddenCount }}
        </div>
      </div>
    </div>

    <div class="flex h-11 items-center px-3">
      <span
        v-for="action in PREVIEW_ACTIONS"
        :key="action.labelKey"
        class="flex flex-1 items-center justify-center gap-2 text-small text-muted-foreground"
      >
        <Icon :name="action.icon" class="size-4" />
        {{ t(action.labelKey) }}
      </span>
    </div>
  </Card>
</template>
