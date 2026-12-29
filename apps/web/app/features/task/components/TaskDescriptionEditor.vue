<script setup lang="ts">
import type { AutosaveStatus } from '~/composables/autosave/autosave-queue';
import EditConflictAlert from '~/components/EditConflictAlert.vue';
import RichTextEditor from '~/components/editor/RichTextEditor.vue';
import { useRichTextEditor } from '~/components/editor/useRichTextEditor';
import {
  useAutosaveTask,
  useCacheTaskText,
  useRemoveCachedTask,
} from '~/features/task/composables/useTaskApi';
import { autosaveKeys } from '~/composables/autosave/autosave-keys';
import { useVersionedAutosave } from '~/composables/autosave/useAutosave';
import { useOpenInWorkspace } from '~/features/workspace/composables/useOpenInWorkspace';

// Props
const props = defineProps<{
  workspaceId: string;
  taskId: string;
  taskTitle: string;
  description: string;
  descriptionVersion?: number;
  /** True while an agent run locks the task. */
  readonly?: boolean;
}>();

// Models
const saveStatus = defineModel<AutosaveStatus>('saveStatus', {
  default: 'saved',
});

// Refs
const conflictAlertRef = useTemplateRef('conflictAlertRef');

// Composables
const { t } = useI18n();
const { mutateAsync: saveTask } = useAutosaveTask(props.taskId);
const removeCachedTask = useRemoveCachedTask();
const cacheText = useCacheTaskText();
const openInWorkspace = useOpenInWorkspace();

const autosave = useVersionedAutosave({
  baseVersion: props.descriptionVersion,
  autosaveKey: autosaveKeys.taskDescription(props.taskId),
  getItemName: () => props.taskTitle,
  getValue: () => latestContent.value,
  save: async (description, expectedDescriptionVersion) => {
    const { task } = await saveTask({
      workspaceId: props.workspaceId,
      taskId: props.taskId,
      description,
      expectedDescriptionVersion,
    });
    return task.descriptionVersion;
  },
  openItem: () => openInWorkspace(props.workspaceId, `/tasks/${props.taskId}`),
  onLeaveWithoutSaving: () => removeCachedTask(props.workspaceId, props.taskId),
});

const latestContent: Ref<string> = ref(
  autosave.restoredValue ?? props.description,
);
const controller = useRichTextEditor({
  content: latestContent.value,
  profile: 'document',
  placeholder: t('task.detail.descriptionPlaceholder'),
  onUpdate: (markdown) => {
    latestContent.value = markdown;
    markChanged();
  },
});
const {
  status,
  markChanged,
  saveNow,
  discardAndStop,
  conflict,
  isKeepingMine,
  keepMine,
  loadCurrent,
  acceptStored,
} = autosave;

watchEffect(() => {
  controller.editor.value?.setEditable(!props.readonly, false);
});

watchEffect(() => {
  saveStatus.value = status.value;
});

// Newer text read from the server, e.g. while a run is polled.
watch(
  () => props.descriptionVersion,
  (version) => {
    if (controller.editor.value && acceptStored(props.description, version)) {
      showDescription(props.description);
    }
  },
);

// Functions
function showDescription(description: string) {
  latestContent.value = description;
  controller.setContent(description);
}

function focusText() {
  controller.editor.value?.view.dom.focus({ preventScroll: true });
}

function handleLoadCurrent() {
  const current = loadCurrent();
  if (!current) {
    return;
  }
  showDescription(current.text);
  cacheText(props.workspaceId, props.taskId, {
    description: current.text,
    descriptionVersion: current.version,
  });
  focusText();
}

function handleKeepMine() {
  focusText();
  void keepMine();
}

function focusConflictAlert() {
  conflictAlertRef.value?.focus();
}

// Lets the page's title field move focus here when the user presses Enter.
defineExpose({
  focus: controller.focusEnd,
  focusConflictAlert,
  saveNow,
  discardAndStop,
});
</script>

<template>
  <div>
    <EditConflictAlert
      v-if="conflict"
      ref="conflictAlertRef"
      class="sticky top-0 z-10"
      :title="t('common.editConflict.taskDescriptionTitle')"
      :is-replaceable="conflict.isReplaceable"
      :is-locked="readonly"
      :is-keeping="isKeepingMine"
      @load-current="handleLoadCurrent"
      @keep-mine="handleKeepMine"
    />
    <RichTextEditor
      :controller="controller"
      class="flex min-h-80 flex-col rounded-md border-0 bg-background px-0 pt-1 pb-5"
    />
  </div>
</template>
