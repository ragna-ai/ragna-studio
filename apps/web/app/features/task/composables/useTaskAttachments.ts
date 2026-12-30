import { toast } from '~/lib/toast';
import {
  CHAT_ATTACHMENT_MAX_FILE_BYTES,
  isAcceptedChatAttachment,
  isImageFilename,
} from '~/features/chat/lib/attachment-mime';
import {
  type TaskAttachment,
  useDeleteTaskAttachment,
  useUploadTaskAttachments,
} from '~/features/task/composables/useTaskApi';
import { toErrorMessage } from '~/lib/api-error';
import { createPrimaryId } from '~/lib/utils';

export type PendingTaskAttachmentStatus = 'uploading' | 'done' | 'error';

export interface PendingTaskAttachment {
  id: string;
  file: File;
  status: PendingTaskAttachmentStatus;
  previewUrl?: string;
  attachment?: TaskAttachment;
  errorMessage?: string;
}

/** Finished items stay in `items`, so TaskAttachments.vue doesn't render them twice. */
export function useTaskAttachments(taskId: MaybeRefOrGetter<string>) {
  const { t } = useI18n();
  const { mutateAsync: uploadAttachments } = useUploadTaskAttachments();
  const { mutateAsync: deleteAttachment } = useDeleteTaskAttachment();

  const items = ref<PendingTaskAttachment[]>([]);

  // The upload can't be cancelled, so it's deleted server-side once the response lands.
  const removedWhileUploading = new Set<string>();

  const isUploading = computed(() =>
    items.value.some((item) => item.status === 'uploading'),
  );

  const finishedAttachments = computed<TaskAttachment[]>(() =>
    items.value
      .filter(
        (
          item,
        ): item is PendingTaskAttachment & { attachment: TaskAttachment } =>
          item.status === 'done' && !!item.attachment,
      )
      .map((item) => item.attachment),
  );

  function validateFile(file: File): string | null {
    if (!isAcceptedChatAttachment(file.name)) {
      return t('task.attachment.errors.unsupportedType', { name: file.name });
    }
    if (file.size > CHAT_ATTACHMENT_MAX_FILE_BYTES) {
      return t('task.attachment.errors.tooLarge', { name: file.name });
    }
    return null;
  }

  async function detachFinished(attachmentId: string) {
    try {
      await deleteAttachment({ taskId: toValue(taskId), attachmentId });
    } catch (error) {
      toast.error(toErrorMessage(error, t('task.attachment.removeFailed')));
    }
  }

  async function runUpload(item: PendingTaskAttachment) {
    item.status = 'uploading';
    item.errorMessage = undefined;

    try {
      const { attachments } = await uploadAttachments({
        taskId: toValue(taskId),
        files: [item.file],
      });
      const [attachment] = attachments;
      if (!attachment) {
        throw new Error('Upload response contained no attachment');
      }

      item.attachment = attachment;
      item.status = 'done';
      if (item.previewUrl) {
        URL.revokeObjectURL(item.previewUrl);
        item.previewUrl = undefined;
      }

      if (removedWhileUploading.delete(item.id)) {
        await detachFinished(attachment.id);
      }
    } catch (error) {
      removedWhileUploading.delete(item.id);
      item.status = 'error';
      item.errorMessage = toErrorMessage(
        error,
        t('task.attachment.uploadFailed'),
      );
    }
  }

  function handleFiles(files: File[]) {
    const acceptedFiles: File[] = [];
    for (const file of files) {
      const validationError = validateFile(file);
      if (validationError) {
        toast.error(validationError);
        continue;
      }
      acceptedFiles.push(file);
    }
    if (acceptedFiles.length === 0) return;

    for (const file of acceptedFiles) {
      // `reactive`, or `runUpload` mutates the raw object and the spinner gets stuck.
      const item = reactive<PendingTaskAttachment>({
        id: createPrimaryId(),
        file,
        status: 'uploading',
        previewUrl: isImageFilename(file.name)
          ? URL.createObjectURL(file)
          : undefined,
      });
      items.value.push(item);
      runUpload(item);
    }
  }

  async function retry(id: string) {
    const item = items.value.find((candidate) => candidate.id === id);
    if (!item) return;
    await runUpload(item);
  }

  async function remove(id: string) {
    const index = items.value.findIndex((item) => item.id === id);
    if (index === -1) return;

    const [item] = items.value.splice(index, 1);
    if (!item) return;
    if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);

    if (item.status === 'uploading') {
      removedWhileUploading.add(item.id);
      return;
    }
    if (item.status === 'done' && item.attachment) {
      await detachFinished(item.attachment.id);
    }
  }

  return {
    items,
    isUploading,
    finishedAttachments,
    handleFiles,
    retry,
    remove,
  };
}
