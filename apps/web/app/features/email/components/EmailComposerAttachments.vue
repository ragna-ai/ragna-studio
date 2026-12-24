<script setup lang="ts">
import EmailAttachmentChip from '~/features/email/components/EmailAttachmentChip.vue';
import EmailMediaPickerDialog from '~/features/email/components/EmailMediaPickerDialog.vue';
import { EMAIL_MAX_TOTAL_ATTACHMENT_BYTES } from '~/features/email/lib/email-attachment-limits';
import { formatFileSize } from '~/features/email/lib/file-size';
import type {
  EmailDraftAttachment,
  MediaListItem,
} from '~/features/email/types';

// Props
// `files`/`media` are sent inline as multipart fields on submit; no eager
// upload step. `draftAttachments` is a third, read-mostly set: a forward
// draft's carried provider attachments - not a model, content is never
// downloaded client-side, only a set the user can shrink via
// `removeDraftAttachment`.
const files = defineModel<File[]>('files', { default: () => [] });
const media = defineModel<MediaListItem[]>('media', { default: () => [] });
const props = defineProps<{
  draftAttachments: EmailDraftAttachment[];
  /** Size of all three sources together. */
  totalBytes: number;
}>();
const emit = defineEmits<{ removeDraftAttachment: [EmailDraftAttachment] }>();

// Refs
const errorId = useId();
const fileInputRef = ref<HTMLInputElement | null>(null);
const isMediaPickerOpen = ref(false);

// Composables
const { locale, t } = useI18n();

// Computed
const isOverLimit = computed(
  () => props.totalBytes > EMAIL_MAX_TOTAL_ATTACHMENT_BYTES,
);
const mediaIds = computed(() => media.value.map((item) => item.id));

// Functions
function openFilePicker() {
  fileInputRef.value?.click();
}

function openMediaPicker() {
  isMediaPickerOpen.value = true;
}

function handleFileChange(event: Event) {
  const input = event.target as HTMLInputElement;
  const selected = Array.from(input.files ?? []);
  input.value = '';
  files.value = [...files.value, ...selected];
}

function removeFile(index: number) {
  files.value = files.value.filter((_, i) => i !== index);
}

function removeMedia(id: string) {
  media.value = media.value.filter((item) => item.id !== id);
}

function handleMediaAttach(picked: MediaListItem[]) {
  media.value = [...media.value, ...picked];
}

function draftAttachmentKey(attachment: EmailDraftAttachment): string {
  return `${attachment.providerMessageId}-${attachment.providerAttachmentId}`;
}

defineExpose({ openFilePicker, openMediaPicker });
</script>

<template>
  <div class="flex flex-col gap-2">
    <ul
      v-if="files.length > 0 || media.length > 0 || draftAttachments.length > 0"
      class="flex flex-wrap gap-2"
      :aria-describedby="isOverLimit ? errorId : undefined"
    >
      <EmailAttachmentChip
        v-for="attachment in draftAttachments"
        :key="`draft-${draftAttachmentKey(attachment)}`"
        :name="attachment.filename"
        :size="attachment.size"
        :mime-type="attachment.mimeType"
        action="remove"
        @action="emit('removeDraftAttachment', attachment)"
      />
      <EmailAttachmentChip
        v-for="(file, index) in files"
        :key="`file-${file.name}-${index}`"
        :name="file.name"
        :size="file.size"
        :mime-type="file.type"
        action="remove"
        @action="removeFile(index)"
      />
      <EmailAttachmentChip
        v-for="item in media"
        :key="`media-${item.id}`"
        :name="item.filename"
        :size="item.size"
        :mime-type="item.mimeType"
        action="remove"
        @action="removeMedia(item.id)"
      />
    </ul>
    <input
      ref="fileInputRef"
      type="file"
      multiple
      class="hidden"
      @change="handleFileChange"
    />
    <div
      v-if="isOverLimit"
      :id="errorId"
      role="alert"
      class="flex items-center gap-1.5 text-small text-destructive"
    >
      <Icon name="hugeicons:alert-02" class="size-4 shrink-0" />
      {{
        t('email.compose.attachments.tooLarge', {
          total: formatFileSize(props.totalBytes, locale, 'up'),
        })
      }}
    </div>

    <EmailMediaPickerDialog
      v-model:open="isMediaPickerOpen"
      :already-attached-ids="mediaIds"
      @attach="handleMediaAttach"
    />
  </div>
</template>
