<script setup lang="ts">
import { SOCIAL_POST_ALT_TEXT_MAX_LENGTH } from '@repo/utils/field-schemas';
import { Button } from '~/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '~/components/ui/dialog';
import { Label } from '~/components/ui/label';
import { Textarea } from '~/components/ui/textarea';
import type { SocialPostMedia } from '~/features/social/composables/useSocialPostApi';
import {
  useDeleteSocialPostMedia,
  useUpdateSocialPostMediaAltText,
} from '~/features/social/composables/useSocialPostApi';

const ALT_TEXT_INPUT_ID = 'social-post-media-alt-text';
const ALT_TEXT_ERROR_ID = 'social-post-media-alt-text-error';

// Props
interface Props {
  postId: string;
  /** The image being edited. The dialog is open while this is set. */
  media: SocialPostMedia | null;
}
const props = defineProps<Props>();

// Emits
const emit = defineEmits<{
  close: [];
}>();

// Refs
const altText = ref('');

// Composables
const { n, t } = useI18n();
const { mutate: saveAltText, isPending: isSaving } =
  useUpdateSocialPostMediaAltText();
const { mutate: deleteMedia, isPending: isRemoving } =
  useDeleteSocialPostMedia();

// Computed
const isBusy = computed(() => isSaving.value || isRemoving.value);
const isAltTextTooLong = computed(
  () => altText.value.length > SOCIAL_POST_ALT_TEXT_MAX_LENGTH,
);

watch(
  () => props.media?.id,
  () => {
    altText.value = props.media?.altText ?? '';
  },
  { immediate: true },
);

// Functions
function handleSave() {
  if (!props.media) {
    return;
  }
  saveAltText(
    { postId: props.postId, mediaId: props.media.id, altText: altText.value },
    { onSuccess: () => emit('close') },
  );
}

function handleRemove() {
  if (!props.media) {
    return;
  }
  deleteMedia(
    { postId: props.postId, mediaId: props.media.id },
    { onSuccess: () => emit('close') },
  );
}
</script>

<template>
  <Dialog :open="!!media" @update:open="(isOpen) => !isOpen && emit('close')">
    <DialogContent class="sm:max-w-180">
      <DialogHeader>
        <DialogTitle>{{ t('social.mediaDialog.title') }}</DialogTitle>
      </DialogHeader>
      <div v-if="media" class="grid grid-cols-[25rem_1fr] items-start gap-6">
        <div class="flex rounded-md bg-surface-subtle">
          <img
            :src="media.imageUrl"
            :alt="altText"
            class="max-h-100 w-full rounded-md object-contain"
          />
        </div>
        <div class="space-y-1.5">
          <Label :for="ALT_TEXT_INPUT_ID">
            {{ t('social.mediaDialog.altLabel') }}
          </Label>
          <Textarea
            :id="ALT_TEXT_INPUT_ID"
            v-model="altText"
            rows="5"
            :placeholder="t('social.mediaDialog.altPlaceholder')"
            :aria-invalid="isAltTextTooLong"
            :aria-describedby="isAltTextTooLong ? ALT_TEXT_ERROR_ID : undefined"
          />
          <p
            v-if="isAltTextTooLong"
            :id="ALT_TEXT_ERROR_ID"
            role="alert"
            class="text-caption text-destructive"
          >
            {{
              t('common.maxLength', { max: n(SOCIAL_POST_ALT_TEXT_MAX_LENGTH) })
            }}
          </p>
          <DialogDescription class="text-caption text-muted-foreground">
            {{ t('social.mediaDialog.altHelp') }}
          </DialogDescription>
        </div>
      </div>
      <DialogFooter class="items-center justify-between">
        <Button
          variant="ghost"
          class="text-destructive hover:text-destructive"
          leading-icon="hugeicons:delete-02"
          :loading="isRemoving"
          :disabled="isBusy"
          @click="handleRemove"
        >
          {{ t('social.mediaDialog.remove') }}
        </Button>
        <div class="flex gap-2">
          <Button variant="outline" :disabled="isBusy" @click="emit('close')">
            {{ t('common.cancel') }}
          </Button>
          <Button
            :loading="isSaving"
            :disabled="isBusy || isAltTextTooLong"
            @click="handleSave"
          >
            {{ t('common.save') }}
          </Button>
        </div>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
