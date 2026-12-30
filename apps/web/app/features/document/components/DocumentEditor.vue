<script setup lang="ts">
import StatusSaveButton from '~/components/status/StatusSaveButton.vue';
import type { SaveStatus } from '~/components/status/StatusSaveButton.vue';
import EditConflictAlert from '~/components/EditConflictAlert.vue';
import RichTextEditor from '~/components/editor/RichTextEditor.vue';
import { useRichTextEditor } from '~/components/editor/useRichTextEditor';
import DocumentActionsMenu from '~/features/document/components/DocumentActionsMenu.vue';
import DocumentRenameDialog from '~/features/document/components/DocumentRenameDialog.vue';
import {
  useAutosaveDocument,
  useCacheDocumentContent,
  useDeleteDocument,
  useExportDocument,
  useRemoveCachedDocument,
  useUpdateDocument,
} from '~/features/document/composables/useDocumentApi';
import { useGetFolders } from '~/features/document/composables/useFolderApi';
import { useOpenInWorkspace } from '~/features/workspace/composables/useOpenInWorkspace';
import type { Document, DocumentExportFormat } from '~/features/document/types';
import { toast } from '~/lib/toast';
import { autosaveKeys } from '~/composables/autosave/autosave-keys';
import { useVersionedAutosave } from '~/composables/autosave/useAutosave';

// Props
const props = defineProps<{ document: Document }>();

// Refs
const isRenameOpen = ref(false);
const conflictAlertRef = useTemplateRef('conflictAlertRef');

// Composables
const { t } = useI18n();
const { confirm } = useConfirmDialog();
const { data: foldersData } = useGetFolders();
const { mutateAsync: saveDocument } = useAutosaveDocument(props.document.id);
const removeCachedDocument = useRemoveCachedDocument();
const cacheContent = useCacheDocumentContent();
const openInWorkspace = useOpenInWorkspace();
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
  conflict,
  isKeepingMine,
  keepMine,
  loadCurrent,
  acceptStored,
} = useVersionedAutosave({
  baseVersion: props.document.contentVersion,
  autosaveKey: autosaveKeys.documentContent(props.document.id),
  getItemName: () => props.document.title,
  getValue: () => latestContent.value,
  save: async (content, expectedContentVersion) => {
    const response = await saveDocument({
      workspaceId: props.document.workspaceId,
      documentId: props.document.id,
      content,
      expectedContentVersion,
    });
    return response.document.contentVersion;
  },
  openItem: () =>
    openInWorkspace(
      props.document.workspaceId,
      `/document/${props.document.id}`,
    ),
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
function showContent(content: string) {
  latestContent.value = content;
  controller.setContent(content);
}

function focusText() {
  controller.editor.value?.view.dom.focus({ preventScroll: true });
}

function handleLoadCurrent() {
  const current = loadCurrent();
  if (!current) {
    return;
  }
  showContent(current.text);
  cacheContent(
    props.document.workspaceId,
    props.document.id,
    current.text,
    current.version,
  );
  focusText();
}

function handleKeepMine() {
  focusText();
  void keepMine();
}

function handleSaveButton() {
  if (conflict.value) {
    conflictAlertRef.value?.focus();
    return;
  }
  void saveNow();
}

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

// Hooks
// Newer text read from the server, e.g. when the user returns to the tab.
watch(
  () => props.document.contentVersion,
  (version) => {
    const { content } = props.document;
    if (controller.editor.value && acceptStored(content, version)) {
      showContent(content);
    }
  },
);
</script>

<template>
  <PagePanel>
    <template #header>
      <NavTopBar :crumbs="crumbs">
        <template #right>
          <StatusSaveButton :status="saveStatus" @save="handleSaveButton" />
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
      <EditConflictAlert
        v-if="conflict"
        ref="conflictAlertRef"
        class="sticky top-4 z-10 mx-auto mt-4 max-w-4xl"
        :title="t('common.editConflict.documentTitle')"
        :is-replaceable="conflict.isReplaceable"
        :is-keeping="isKeepingMine"
        @load-current="handleLoadCurrent"
        @keep-mine="handleKeepMine"
      />
      <RichTextEditor
        :controller="controller"
        class="mx-auto mt-8 flex min-h-full max-w-4xl flex-col rounded-sm border bg-background px-16 py-12 shadow-md"
      />
    </div>
    <DocumentRenameDialog v-model:open="isRenameOpen" :document="document" />
  </PagePanel>
</template>
