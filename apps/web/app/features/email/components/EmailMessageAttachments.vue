<script setup lang="ts">
import { Spinner } from '~/components/ui/spinner';
import EmailAttachmentChip from '~/features/email/components/EmailAttachmentChip.vue';
import {
  useDownloadEmailAttachment,
  useGetEmailMessageAttachments,
} from '~/features/email/composables/useEmailMessageApi';

// Props
const props = defineProps<{ messageId: string; expanded: boolean }>();

// Composables
const { t } = useI18n();
const messageIdRef = computed(() => props.messageId);
const expandedRef = computed(() => props.expanded);
const { data, isLoading } = useGetEmailMessageAttachments(messageIdRef, {
  enabled: expandedRef,
});
const {
  mutate: downloadAttachment,
  variables: downloadingVariables,
  isPending: isDownloading,
} = useDownloadEmailAttachment();

function isRowDownloading(partId: string): boolean {
  return (
    isDownloading.value &&
    downloadingVariables.value?.attachment.partId === partId
  );
}
</script>

<template>
  <div
    v-if="props.expanded && (isLoading || data?.attachments.length)"
    class="mt-4"
  >
    <div
      v-if="isLoading"
      class="flex items-center gap-2 text-caption text-muted-foreground"
    >
      <Spinner class="size-3" />
      {{ t('email.attachments.loading') }}
    </div>
    <ul v-else class="flex flex-wrap gap-2">
      <EmailAttachmentChip
        v-for="attachment in data?.attachments ?? []"
        :key="attachment.partId"
        :name="attachment.filename"
        :size="attachment.size"
        :mime-type="attachment.mimeType"
        action="download"
        :busy="isRowDownloading(attachment.partId)"
        @action="downloadAttachment({ messageId: props.messageId, attachment })"
      />
    </ul>
  </div>
</template>
