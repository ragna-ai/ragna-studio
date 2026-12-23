<script setup lang="ts">
import type { AutosaveStatus } from '~/composables/autosave/autosave-queue';
import RichTextEditor from '~/components/editor/RichTextEditor.vue';
import { useRichTextEditor } from '~/components/editor/useRichTextEditor';
import {
  useAutosaveTask,
  useRemoveCachedTask,
} from '~/features/task/composables/useTaskApi';
import { autosaveKeys } from '~/composables/autosave/autosave-keys';
import { useAutosave } from '~/composables/autosave/useAutosave';

// Props
const props = defineProps<{
  workspaceId: string;
  taskId: string;
  taskTitle: string;
  description: string;
  readonly?: boolean;
}>();

// Models
const saveStatus = defineModel<AutosaveStatus>('saveStatus', {
  default: 'saved',
});

// Composables
const { t } = useI18n();
const { mutateAsync: saveTask } = useAutosaveTask(props.taskId);
const removeCachedTask = useRemoveCachedTask();

const autosave = useAutosave<string>({
  autosaveKey: autosaveKeys.taskDescription(props.taskId),
  getItemName: () => props.taskTitle,
  getValue: () => latestContent.value,
  save: (description) =>
    saveTask({
      workspaceId: props.workspaceId,
      taskId: props.taskId,
      description,
    }),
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
const { status, markChanged, saveNow, discardAndStop } = autosave;

watchEffect(() => {
  controller.editor.value?.setEditable(!props.readonly, false);
});

watchEffect(() => {
  saveStatus.value = status.value;
});

// Lets the page's title field move focus here when the user presses Enter.
defineExpose({ focus: controller.focusEnd, saveNow, discardAndStop });
</script>

<template>
  <RichTextEditor
    :controller="controller"
    class="flex min-h-80 flex-col rounded-md border-0 bg-background px-0 pt-1 pb-5"
  />
</template>
