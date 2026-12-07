<script setup lang="ts">
import { toast } from '~/lib/toast';
import { Spinner } from '~/components/ui/spinner';
import SocialPostMediaDialog from '~/features/social/components/SocialPostMediaDialog.vue';
import SocialPostMediaThumbnail from '~/features/social/components/SocialPostMediaThumbnail.vue';
import type { SocialPostMedia } from '~/features/social/composables/useSocialPostApi';
import {
  SOCIAL_POST_ALLOWED_MEDIA_MIME_TYPES,
  SOCIAL_POST_MAX_MEDIA,
  SOCIAL_POST_MAX_MEDIA_BYTES,
  useDeleteSocialPostMedia,
  usePendingSocialPostMediaUploads,
} from '~/features/social/composables/useSocialPostApi';

// Props
interface Props {
  /** Null while the post is not created yet. */
  postId: string | null;
  media: SocialPostMedia[];
  editable: boolean;
}
const props = defineProps<Props>();

// Emits
const emit = defineEmits<{
  /** Files that passed the type, size and count checks. */
  addFiles: [files: File[]];
}>();

// Refs
const fileInputRef = ref<HTMLInputElement | null>(null);
const editingMediaId = ref<string | null>(null);

// Composables
const { t } = useI18n();
const pendingUploads = usePendingSocialPostMediaUploads(() => props.postId);
const {
  mutate: deleteMedia,
  isPending: isDeleting,
  variables: deletingVariables,
} = useDeleteSocialPostMedia();

// Computed
const attachedCount = computed(
  () => props.media.length + pendingUploads.value.length,
);
const canAttachMore = computed(
  () => props.editable && attachedCount.value < SOCIAL_POST_MAX_MEDIA,
);
const mediaWithoutAltText = computed(() =>
  props.media.filter((item) => !item.altText?.trim()),
);
const editingMedia = computed(
  () => props.media.find((item) => item.id === editingMediaId.value) ?? null,
);

// Functions
function isRowDeleting(mediaId: string) {
  return isDeleting.value && deletingVariables.value?.mediaId === mediaId;
}

function openFilePicker() {
  fileInputRef.value?.click();
}

function openFirstWithoutAltText() {
  editingMediaId.value = mediaWithoutAltText.value[0]?.id ?? null;
}

function isAllowedMimeType(mimeType: string): boolean {
  return (SOCIAL_POST_ALLOWED_MEDIA_MIME_TYPES as readonly string[]).includes(
    mimeType,
  );
}

function validateFile(file: File): string | null {
  if (!isAllowedMimeType(file.type)) {
    return t('social.media.errors.unsupportedType');
  }
  if (file.size > SOCIAL_POST_MAX_MEDIA_BYTES) {
    return t('social.media.errors.tooLarge');
  }
  return null;
}

function handleFileChange(event: Event) {
  const input = event.target as HTMLInputElement;
  const files = Array.from(input.files ?? []);
  input.value = '';

  // Count locally: the pending uploads only update after the parent starts them.
  let nextCount = attachedCount.value;
  const acceptedFiles: File[] = [];

  for (const file of files) {
    if (nextCount >= SOCIAL_POST_MAX_MEDIA) {
      toast.error(
        t('social.media.errors.tooMany', { max: SOCIAL_POST_MAX_MEDIA }),
      );
      break;
    }

    const validationError = validateFile(file);
    if (validationError) {
      toast.error(validationError);
      continue;
    }

    nextCount += 1;
    acceptedFiles.push(file);
  }

  if (acceptedFiles.length > 0) {
    emit('addFiles', acceptedFiles);
  }
}

function handleRemove(mediaId: string) {
  if (!props.postId) {
    return;
  }
  deleteMedia({ postId: props.postId, mediaId });
}
</script>

<template>
  <section v-if="editable || media.length > 0" class="space-y-3">
    <h2
      class="text-small-strong"
      :class="{ 'text-muted-foreground': !editable }"
    >
      {{ t('social.media.label') }}
    </h2>

    <div class="flex flex-wrap items-center gap-2">
      <SocialPostMediaThumbnail
        v-for="item in media"
        :key="item.id"
        size="md"
        kind="image"
        :media="item"
        :editable="editable"
        :is-removing="isRowDeleting(item.id)"
        :class="{ 'opacity-50': !editable }"
        @edit="editingMediaId = $event"
        @remove="handleRemove"
      />

      <div
        v-for="(pending, index) in pendingUploads"
        :key="`pending-${index}`"
        class="flex size-24 shrink-0 animate-pulse items-center justify-center rounded-md border bg-muted"
        :title="pending?.file.name"
      >
        <Spinner class="size-5" />
      </div>

      <template v-if="canAttachMore">
        <input
          ref="fileInputRef"
          type="file"
          multiple
          accept="image/jpeg,image/png,image/gif"
          class="hidden"
          @change="handleFileChange"
        />
        <SocialPostMediaThumbnail size="md" kind="add" @add="openFilePicker" />
      </template>
    </div>

    <p v-if="!postId && editable" class="text-caption text-muted-foreground">
      {{ t('social.media.hint') }}
    </p>

    <p
      v-if="editable && mediaWithoutAltText.length > 0"
      class="text-caption text-muted-foreground"
    >
      {{
        t(
          'social.media.missingAlt',
          { n: mediaWithoutAltText.length },
          mediaWithoutAltText.length,
        )
      }}
      ·
      <button
        type="button"
        class="text-foreground underline underline-offset-4"
        @click="openFirstWithoutAltText"
      >
        {{ t('social.media.addAlt') }}
      </button>
    </p>

    <SocialPostMediaDialog
      v-if="postId"
      :post-id="postId"
      :media="editingMedia"
      @close="editingMediaId = null"
    />
  </section>
</template>
