import { toast } from '~/lib/toast';
import {
  type ChatAttachment,
  useDeleteChatAttachment,
  useUploadChatAttachments,
} from '~/features/chat/composables/useChatApi';
import {
  CHAT_ATTACHMENT_MAX_FILE_BYTES,
  isAcceptedChatAttachment,
  isImageFilename,
} from '~/features/chat/lib/attachment-mime';
import { toErrorMessage } from '~/lib/api-error';
import { createPrimaryId } from '~/lib/utils';

export type PendingAttachmentStatus = 'uploading' | 'done' | 'error';

export interface PendingAttachment {
  id: string;
  file: File;
  status: PendingAttachmentStatus;
  previewUrl?: string;
  attachment?: ChatAttachment;
  errorMessage?: string;
}

/** `ensureChat` is injected because the parent owns lazy chat creation. */
export function useChatAttachments(ensureChat: () => Promise<string>) {
  const { t } = useI18n();
  const { mutateAsync: uploadAttachments } = useUploadChatAttachments();
  const { mutateAsync: deleteAttachment } = useDeleteChatAttachment();

  const items = ref<PendingAttachment[]>([]);

  // The upload can't be cancelled, so it's detached server-side once the response lands.
  const removedWhileUploading = new Set<string>();

  const isUploading = computed(() =>
    items.value.some((item) => item.status === 'uploading'),
  );

  const finishedAttachments = computed<ChatAttachment[]>(() =>
    items.value
      .filter(
        (item): item is PendingAttachment & { attachment: ChatAttachment } =>
          item.status === 'done' && !!item.attachment,
      )
      .map((item) => item.attachment),
  );

  function validateFile(file: File): string | null {
    if (!isAcceptedChatAttachment(file.name)) {
      return t('chat.input.errors.unsupportedType', { name: file.name });
    }
    if (file.size > CHAT_ATTACHMENT_MAX_FILE_BYTES) {
      return t('chat.input.errors.tooLarge', { name: file.name });
    }
    return null;
  }

  async function detachFinished(attachmentId: string) {
    try {
      const chatId = await ensureChat();
      await deleteAttachment({ chatId, attachmentId });
    } catch (error) {
      toast.error(toErrorMessage(error, t('chat.attachment.removeFailed')));
    }
  }

  async function runUpload(chatId: string, item: PendingAttachment) {
    item.status = 'uploading';
    item.errorMessage = undefined;

    try {
      const { attachments } = await uploadAttachments({
        chatId,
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
        t('chat.attachment.uploadFailed'),
      );
    }
  }

  async function handleFiles(files: File[]) {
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

    let chatId: string;
    try {
      chatId = await ensureChat();
    } catch {
      toast.error(t('chat.attachment.chatUnavailable'));
      return;
    }

    for (const file of acceptedFiles) {
      // `reactive`, or `runUpload` would mutate the raw object and the UI would never update.
      const item = reactive<PendingAttachment>({
        id: createPrimaryId(),
        file,
        status: 'uploading',
        previewUrl: isImageFilename(file.name)
          ? URL.createObjectURL(file)
          : undefined,
      });
      items.value.push(item);
      runUpload(chatId, item);
    }
  }

  async function retry(id: string) {
    const item = items.value.find((candidate) => candidate.id === id);
    if (!item) return;
    const chatId = await ensureChat();
    await runUpload(chatId, item);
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

  function clear() {
    for (const item of items.value) {
      if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
    }
    items.value = [];
  }

  return {
    items,
    isUploading,
    finishedAttachments,
    handleFiles,
    retry,
    remove,
    clear,
  };
}
