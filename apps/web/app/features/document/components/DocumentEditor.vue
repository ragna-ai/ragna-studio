<script setup lang="ts">
import StatusSaveButton, {
  type SaveStatus,
} from '~/components/status/StatusSaveButton.vue';
import RichTextEditor from '~/components/editor/RichTextEditor.vue';
import { useRichTextEditor } from '~/components/editor/useRichTextEditor';
import DocumentActionsMenu from '~/features/document/components/DocumentActionsMenu.vue';
import DocumentRenameDialog from '~/features/document/components/DocumentRenameDialog.vue';
import {
  useAutosaveDocument,
  useDeleteDocument,
  useExportDocument,
  useRemoveCachedDocument,
  useUpdateDocument,
} from '~/features/document/composables/useDocumentApi';
import { useGetFolders } from '~/features/document/composables/useFolderApi';
import type { Document, DocumentExportFormat } from '~/features/document/types';
import { toast } from '~/lib/toast';
import { autosaveKeys } from '~/composables/autosave/autosave-keys';
import { useAutosave } from '~/composables/autosave/useAutosave';

// Props
const props = defineProps<{ document: Document }>();

// Refs
const isRenameOpen = ref(false);

// Composables
const { t } = useI18n();
const { confirm } = useConfirmDialog();
const { data: foldersData } = useGetFolders();
const { mutateAsync: saveDocument } = useAutosaveDocument(props.document.id);
const removeCachedDocument = useRemoveCachedDocument();
const { mutate: moveDocument } = useUpdateDocument();
const { mutateAsync: deleteDocument } = useDeleteDocument();
const { mutate: exportDocument, isPending: isExporting } = useExportDocument(
  () => props.document.id,
  () => props.document.title,
);
// Sends the content only, so a save never overwrites a title renamed
// through the dialog.
const {
  restoredValue,
  status: autosaveStatus,
  markChanged,
  saveNow,
  discardAndStop,
} = useAutosave<string>({
  autosaveKey: autosaveKeys.documentContent(props.document.id),
  getItemName: () => props.document.title,
  getValue: () => latestContent.value,
  save: (content) =>
    saveDocument({
      workspaceId: props.document.workspaceId,
      documentId: props.document.id,
      content,
    }),
  onLeaveWithoutSaving: () =>
    removeCachedDocument(props.document.workspaceId, props.document.id),
});

const latestContent: Ref<string> = ref(restoredValue ?? props.document.content);
const controller = useRichTextEditor({
  content: latestContent.value,
  profile: 'document',
  autofocus: 'start',
  placeholder: t('document.editor.contentPlaceholder'),
  onUpdate: (markdown) => {
    latestContent.value = markdown;
    markChanged();
  },
});

// Computed
// Nothing here blocks saving, so the button never needs a blocked state.
const saveStatus = computed<SaveStatus>(() =>
  autosaveStatus.value === 'blocked' ? 'saved' : autosaveStatus.value,
);

const folders = computed(() => foldersData.value?.folders ?? []);

const crumbs = computed<PageCrumb[]>(() => {
  const { folderId, folderName, title } = props.document;
  const folderCrumbs: PageCrumb[] = folderId
    ? [{ label: folderName ?? '', to: `/document?folder=${folderId}` }]
    : [];
  return [
    { label: t('document.list.title'), to: '/document' },
    ...folderCrumbs,
    { label: title },
  ];
});

// Functions
function handleExport(format: DocumentExportFormat) {
  exportDocument({ format });
}

function handleMove(folderId: string | null) {
  moveDocument(
    { documentId: props.document.id, folderId },
    { onSuccess: () => toast.success(t('document.list.item.moveSuccess')) },
  );
}

async function handleDelete() {
  const confirmed = await confirm({
    title: t('document.deleteConfirm.title'),
    message: t('document.deleteConfirm.message'),
    confirmLabel: t('common.delete'),
    cancelLabel: t('common.cancel'),
    variant: 'destructive',
  });
  if (!confirmed) {
    return;
  }
  const { id, folderId } = props.document;
  try {
    await deleteDocument(id);
  } catch {
    return;
  }
  discardAndStop();
  await navigateTo(folderId ? `/document?folder=${folderId}` : '/document');
}
</script>

<template>
  <PagePanel>
    <template #header>
      <NavTopBar :crumbs="crumbs">
        <template #right>
          <StatusSaveButton :status="saveStatus" @save="saveNow" />
          <DocumentActionsMenu
            :folder-id="document.folderId"
            :folders="folders"
            :is-exporting="isExporting"
            @rename="isRenameOpen = true"
            @export="handleExport"
            @move="handleMove"
            @delete="handleDelete"
          />
        </template>
      </NavTopBar>
    </template>
    <div class="h-full min-h-0 overflow-y-auto bg-canvas pb-10">
      <RichTextEditor
        :controller="controller"
        class="mx-auto mt-8 flex min-h-full max-w-4xl flex-col rounded-sm border bg-background px-16 py-12 shadow-md"
      />
    </div>
    <DocumentRenameDialog v-model:open="isRenameOpen" :document="document" />
  </PagePanel>
</template>
