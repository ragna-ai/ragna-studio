<script setup lang="ts">
import { CornerUpLeftIcon } from '@lucide/vue';
import { useQueryClient } from '@tanstack/vue-query';
import EditConflictAlert from '~/components/EditConflictAlert.vue';
import StatusSaveButton from '~/components/status/StatusSaveButton.vue';
import type { SaveStatus } from '~/components/status/StatusSaveButton.vue';
import type { AutosaveStatus } from '~/composables/autosave/autosave-queue';
import TaskAttachments from '~/features/task/components/TaskAttachments.vue';
import TaskComments from '~/features/task/components/TaskComments.vue';
import TaskDescriptionEditor from '~/features/task/components/TaskDescriptionEditor.vue';
import TaskPropertiesSidebar from '~/features/task/components/TaskPropertiesSidebar.vue';
import TaskRunsButton from '~/features/task/components/TaskRunsButton.vue';
import TaskRunsSheet from '~/features/task/components/TaskRunsSheet.vue';
import TaskSubtaskList from '~/features/task/components/TaskSubtaskList.vue';
import {
  useAutosaveTask,
  useCacheTaskText,
  useDeleteTask,
  useGetTask,
  useRemoveCachedTask,
} from '~/features/task/composables/useTaskApi';
import { useGetTaskLabels } from '~/features/task/composables/useTaskLabelApi';
import { taskCommentKeys } from '~/features/task/composables/useTaskCommentApi';
import { taskRunKeys } from '~/features/task/composables/useTaskRunApi';
import { taskRunPollInterval } from '~/features/task/lib/task-run-display';
import { formatTaskDisplayId } from '~/features/task/lib/task-display';
import type { TaskDetailResponse } from '~/features/task/types';
import { autosaveKeys } from '~/composables/autosave/autosave-keys';
import { useVersionedAutosave } from '~/composables/autosave/useAutosave';
import { useOpenInWorkspace } from '~/features/workspace/composables/useOpenInWorkspace';
import { useAutosaveSettled } from '~/composables/autosave/useAutosaveSettled';

definePageMeta({
  validate: (route) => hasValidTaskId(route.params),
});

const route = useRoute();
const taskId = computed(() => route.params.taskId as string);

// Refs
const title = ref('');
const isRunsSheetOpen = ref(false);
const descriptionSaveStatus = ref<AutosaveStatus>('saved');
const descriptionEditorRef = useTemplateRef('descriptionEditorRef');
const titleInputRef = useTemplateRef('titleInputRef');
const titleAlertRef = useTemplateRef('titleAlertRef');

// Composables
const { t } = useI18n();
const { confirm } = useConfirmDialog();

const queryClient = useQueryClient();
const workspaceId = useActiveWorkspaceId();
const {
  data: taskData,
  error: taskError,
  refetch: refetchTask,
} = useGetTask(taskId, {
  refetchInterval: (query: { state: { data?: TaskDetailResponse } }) =>
    taskRunPollInterval(!!query.state.data?.task.activeRun),
});
const isSettled = useAutosaveSettled('task', taskId, refetchTask);
const { data: labelsData } = useGetTaskLabels();
const { mutateAsync: saveTask } = useAutosaveTask(taskId);
const { mutateAsync: deleteTask } = useDeleteTask();
const removeCachedTask = useRemoveCachedTask();
const cacheText = useCacheTaskText();
const openInWorkspace = useOpenInWorkspace();

// Fixed for the title autosave: a late retry must not follow the route or the workspace switcher.
const openedTaskId = taskId.value;
let openedTaskWorkspaceId = workspaceId.value;

const {
  restoredValue: restoredTitle,
  status: titleSaveStatus,
  markChanged: markTitleChanged,
  saveNow: saveTitleNow,
  saveEdits: saveTitleEdits,
  discardAndStop: discardTitleAndStop,
  conflict: titleConflict,
  isKeepingMine: isKeepingTitle,
  keepMine: keepTitle,
  loadCurrent: loadCurrentTitle,
  acceptStored: acceptStoredTitle,
} = useVersionedAutosave({
  // The task is read below. Its version is taken over together with the title.
  baseVersion: undefined,
  autosaveKey: autosaveKeys.taskTitle(openedTaskId),
  getItemName: () => title.value,
  getValue: () => title.value,
  save: async (savedTitle, expectedTitleVersion) => {
    const { task: savedTask } = await saveTask({
      workspaceId: openedTaskWorkspaceId,
      taskId: openedTaskId,
      title: savedTitle,
      expectedTitleVersion,
    });
    return savedTask.titleVersion;
  },
  openItem: () =>
    openInWorkspace(openedTaskWorkspaceId, `/tasks/${openedTaskId}`),
  onLeaveWithoutSaving: () =>
    removeCachedTask(openedTaskWorkspaceId, openedTaskId),
});

title.value = restoredTitle ?? '';

// Computed
const task = computed(() =>
  isSettled.value ? taskData.value?.task : undefined,
);
const saveStatus = computed<SaveStatus>(() => {
  const statuses = [titleSaveStatus.value, descriptionSaveStatus.value];
  if (statuses.includes('conflict')) {
    return 'conflict';
  }
  if (statuses.includes('failed')) {
    return 'failed';
  }
  return statuses.includes('saving') ? 'saving' : 'saved';
});
const labels = computed(() => labelsData.value?.taskLabels ?? []);
const isLocked = computed(() => !!task.value?.activeRun);

// Reads from the `title` ref (not `task.value.title`) so the trail stays live
// with the h1 while a save is still pending.
const crumbs = computed<PageCrumb[]>(() => [
  { label: t('task.list.title'), to: '/tasks' },
  {
    label: task.value
      ? `${formatTaskDisplayId(task.value.number)}: ${title.value}`
      : '',
  },
]);

watch(
  task,
  (value) => {
    if (value?.id === openedTaskId) {
      openedTaskWorkspaceId = value.workspaceId;
    }
    if (value && acceptStoredTitle(value.title, value.titleVersion)) {
      title.value = value.title;
    }
  },
  { immediate: true },
);

// A run that just ended posted a comment and wrote a history entry.
watch(
  () => task.value?.activeRun?.id ?? null,
  (activeRunId, previousRunId) => {
    if (activeRunId !== null || previousRunId === null) {
      return;
    }
    queryClient.invalidateQueries({
      queryKey: taskCommentKeys.list(workspaceId, taskId),
    });
    queryClient.invalidateQueries({
      queryKey: taskRunKeys.list(workspaceId, taskId),
    });
  },
);

useHead({
  title: computed(() => task.value?.title ?? t('task.detail.title')),
});

// Functions
function saveAll() {
  saveTitleNow();
  descriptionEditorRef.value?.saveNow();
  if (titleConflict.value) {
    titleAlertRef.value?.focus();
    return;
  }
  descriptionEditorRef.value?.focusConflictAlert();
}

function focusTitle() {
  titleInputRef.value?.focus();
}

function handleLoadCurrentTitle() {
  const current = loadCurrentTitle();
  if (!current) {
    return;
  }
  title.value = current.text;
  cacheText(openedTaskWorkspaceId, openedTaskId, {
    title: current.text,
    titleVersion: current.version,
  });
  focusTitle();
}

function handleKeepTitle() {
  focusTitle();
  void keepTitle();
}

function handleTitleInput(event: Event) {
  title.value = (event.target as HTMLInputElement).value;
  markTitleChanged();
}

function handleTitleEnter() {
  saveTitleEdits();
  descriptionEditorRef.value?.focus();
}

async function handleDelete() {
  if (!task.value) {
    return;
  }
  const confirmed = await confirm({
    title: t('task.detail.deleteConfirmTitle'),
    message: t('task.detail.deleteConfirmMessage'),
    confirmLabel: t('common.delete'),
    cancelLabel: t('common.cancel'),
    variant: 'destructive',
  });
  if (!confirmed) {
    return;
  }
  try {
    await deleteTask(task.value.id);
  } catch {
    return;
  }
  discardTitleAndStop();
  descriptionEditorRef.value?.discardAndStop();
  await navigateTo('/tasks');
}
</script>

<template>
  <PagePanel>
    <template #header>
      <NavTopBar :crumbs="crumbs">
        <template #right>
          <template v-if="task">
            <TaskRunsButton :task-id="task.id" @open="isRunsSheetOpen = true" />
            <StatusSaveButton :status="saveStatus" @save="saveAll" />
          </template>
        </template>
      </NavTopBar>
    </template>
    <div v-if="task" class="flex h-full flex-col">
      <div class="flex min-h-0 flex-1 overflow-hidden">
        <div class="min-h-0 flex-1 overflow-y-auto p-6">
          <div class="mx-auto max-w-3xl space-y-4">
            <NuxtLinkLocale
              v-if="task.parentTaskId"
              :to="`/tasks/${task.parentTaskId}`"
              class="flex w-fit items-center gap-1.5 text-xs text-muted-foreground hover:underline"
            >
              <CornerUpLeftIcon class="size-3.5" />
              {{ t('task.detail.backToParent') }}
            </NuxtLinkLocale>

            <!-- The page's one semantic h1 wraps the editable input (same
               pattern as components/InlineNameField.vue), so the title
               keeps proper heading structure in the document outline while
               still behaving as a plain in-place text field. -->
            <h1 class="text-2xl font-semibold">
              <input
                ref="titleInputRef"
                :value="title"
                :readonly="isLocked"
                :placeholder="t('task.detail.titlePlaceholder')"
                :aria-label="t('task.detail.rename')"
                class="w-full truncate rounded-sm border-none bg-transparent p-0 text-2xl font-semibold text-foreground outline-none placeholder:text-muted-foreground/60 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
                @input="handleTitleInput"
                @blur="saveTitleEdits"
                @keydown.enter.prevent="handleTitleEnter"
              />
            </h1>

            <EditConflictAlert
              v-if="titleConflict"
              ref="titleAlertRef"
              :title="t('common.editConflict.taskTitleTitle')"
              :is-replaceable="titleConflict.isReplaceable"
              :is-locked="isLocked"
              :is-keeping="isKeepingTitle"
              @load-current="handleLoadCurrentTitle"
              @keep-mine="handleKeepTitle"
            />

            <div class="space-y-6">
              <TaskDescriptionEditor
                ref="descriptionEditorRef"
                v-model:save-status="descriptionSaveStatus"
                :workspace-id="task.workspaceId"
                :task-id="task.id"
                :task-title="title"
                :description="task.description"
                :description-version="task.descriptionVersion"
                :readonly="isLocked"
              />

              <TaskAttachments :task-id="task.id" :readonly="isLocked" />

              <TaskSubtaskList
                v-if="!task.parentTaskId"
                :parent-task-id="task.id"
                :subtasks="task.subtasks"
              />

              <TaskComments :task-id="task.id" />
            </div>
          </div>
        </div>

        <TaskPropertiesSidebar
          :task="task"
          :labels="labels"
          @delete="handleDelete"
        />
      </div>
      <TaskRunsSheet v-model:open="isRunsSheetOpen" :task-id="task.id" />
    </div>
    <div v-else-if="taskError" class="flex h-full items-center justify-center">
      <p class="text-sm text-muted-foreground">
        {{ taskError.message || t('task.detail.loadError') }}
      </p>
    </div>
    <div v-else class="flex h-full items-center justify-center">
      <p class="text-sm text-muted-foreground">
        {{ t('task.detail.loading') }}
      </p>
    </div>
  </PagePanel>
</template>
