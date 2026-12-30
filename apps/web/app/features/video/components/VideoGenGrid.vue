<script setup lang="ts">
// Imports
import { toast } from '~/lib/toast';
import VideoGenPreviewDialog from '~/features/video/components/VideoGenPreviewDialog.vue';
import type {
  GeneratedVideo,
  VideoGenAspectRatio,
} from '~/features/video/composables/useVideoGenApi';
import {
  useDeleteGenVideo,
  useEnhanceGenVideo,
  useGetGenVideos,
} from '~/features/video/composables/useVideoGenApi';

// Composables
// No pager in this grid yet, so ask for a high limit to get all of the videos.
const { data, isLoading, isError } = useGetGenVideos({ limit: 100 });
const { mutate: enhanceVideo } = useEnhanceGenVideo();
const { mutateAsync: deleteGenVideo } = useDeleteGenVideo();
const { t } = useI18n();
const { confirm } = useConfirmDialog();

// Refs
const previewVideo = ref<GeneratedVideo | null>(null);
// Plain Map on purpose: DOM handles that are never rendered.
const videoElements = new Map<string, HTMLVideoElement>();
// Not the mutation's isPending, which only reflects the most recent call.
const enhancingDraftId = ref<string | null>(null);
const deletingVideoId = ref<string | null>(null);

// Computed
const videos = computed(() => data.value?.genVideos ?? []);
const isEmpty = computed(() => !isLoading.value && videos.value.length === 0);

// Functions
function setVideoElement(id: string, el: unknown) {
  if (el instanceof HTMLVideoElement) {
    videoElements.set(id, el);
  } else {
    videoElements.delete(id);
  }
}

function playPreview(id: string) {
  void videoElements
    .get(id)
    ?.play()
    .catch(() => {});
}

function stopPreview(id: string) {
  const video = videoElements.get(id);
  if (!video) return;
  video.pause();
  video.currentTime = 0;
}

// 'auto' has no known shape before playback, so aspect-video is the fallback.
const TILE_ASPECT_CLASS: Record<VideoGenAspectRatio, string> = {
  '21:9': 'aspect-[21/9]',
  '2:1': 'aspect-[2/1]',
  '16:9': 'aspect-video',
  '4:3': 'aspect-[4/3]',
  '1:1': 'aspect-square',
  '3:4': 'aspect-[3/4]',
  '9:16': 'aspect-[9/16]',
  auto: 'aspect-video',
};

function tileAspectClass(video: GeneratedVideo) {
  return video.aspectRatio
    ? TILE_ASPECT_CLASS[video.aspectRatio]
    : 'aspect-video';
}

function isEnhanceableDraft(video: GeneratedVideo) {
  return video.isDraft && video.status === 'completed';
}

// Mirrors the server's check for the disabled state. A failed enhance can be retried.
function hasActiveEnhance(draftId: string) {
  return videos.value.some(
    (video) => video.parentGenVideoId === draftId && video.status !== 'failed',
  );
}

function isEnhanceDisabled(video: GeneratedVideo) {
  return enhancingDraftId.value === video.id || hasActiveEnhance(video.id);
}

async function deleteFailedVideo(video: GeneratedVideo) {
  const confirmed = await confirm({
    title: t('videogen.deleteConfirm.title'),
    message: t('videogen.deleteConfirm.message'),
    confirmLabel: t('common.delete'),
    cancelLabel: t('common.cancel'),
    variant: 'destructive',
  });
  if (!confirmed) return;

  deletingVideoId.value = video.id;
  try {
    await deleteGenVideo(video.id);
    toast.success(t('videogen.preview.deleteSuccess'));
  } catch {
    // useDeleteGenVideo already toasts the error.
  } finally {
    deletingVideoId.value = null;
  }
}

function handleEnhance(video: GeneratedVideo) {
  if (isEnhanceDisabled(video)) return;

  enhancingDraftId.value = video.id;
  enhanceVideo(video.id, {
    onSettled: () => {
      enhancingDraftId.value = null;
    },
  });
}
</script>

<template>
  <p v-if="isError" class="py-12 text-center text-sm text-destructive">
    {{ $t('videogen.grid.loadError') }}
  </p>
  <p
    v-else-if="isEmpty"
    class="py-12 text-center text-sm text-muted-foreground"
  >
    {{ $t('videogen.grid.empty') }}
  </p>
  <div v-else class="grid grid-cols-2 gap-4 lg:grid-cols-3">
    <div
      v-for="video in videos"
      :key="video.id"
      class="relative overflow-hidden rounded-lg"
    >
      <Badge
        v-if="video.isDraft"
        variant="secondary"
        class="absolute top-2 left-2 z-10"
      >
        {{ $t('videogen.grid.draftBadge') }}
      </Badge>

      <button
        v-if="video.status === 'completed' && video.videoUrl"
        type="button"
        class="group block w-full cursor-zoom-in overflow-hidden rounded-lg focus-visible:outline-2 focus-visible:outline-ring"
        :class="tileAspectClass(video)"
        @mouseenter="playPreview(video.id)"
        @mouseleave="stopPreview(video.id)"
        @click="previewVideo = video"
      >
        <video
          :ref="(el) => setVideoElement(video.id, el)"
          :src="video.videoUrl"
          preload="metadata"
          muted
          loop
          playsinline
          class="size-full object-cover group-hover:shadow-md group-hover:shadow-black/30"
        />
      </button>

      <GenerationFailedTile
        v-else-if="video.status === 'failed'"
        :prompt="video.prompt"
        :error="video.error ?? $t('videogen.grid.failed')"
        :is-deleting="deletingVideoId === video.id"
        :class="tileAspectClass(video)"
        @delete="deleteFailedVideo(video)"
      />

      <GenerationPendingTile
        v-else
        :prompt="video.prompt"
        :class="tileAspectClass(video)"
      />

      <div
        v-if="isEnhanceableDraft(video)"
        class="absolute right-2 bottom-2 z-10"
      >
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger as-child>
              <span>
                <Button
                  :loading="enhancingDraftId === video.id"
                  leading-icon="hugeicons:sparkles"
                  type="button"
                  size="sm"
                  variant="outline"
                  :disabled="isEnhanceDisabled(video)"
                  @click.stop="handleEnhance(video)"
                >
                  {{ $t('videogen.grid.enhance') }}
                </Button>
              </span>
            </TooltipTrigger>
            <TooltipContent v-if="isEnhanceDisabled(video)">
              {{ $t('videogen.grid.enhanceDisabledReason') }}
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>
      </div>
    </div>
  </div>

  <VideoGenPreviewDialog
    :video="previewVideo"
    :has-active-enhance="
      previewVideo ? hasActiveEnhance(previewVideo.id) : false
    "
    @close="previewVideo = null"
  />
</template>
