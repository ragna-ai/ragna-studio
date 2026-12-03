import { useDebounceFn, useEventListener } from '@vueuse/core';
import {
  AUTOSAVE_DELAY_MS,
  type WorkflowSaveState,
} from '~/features/workflow/composables/useWorkflowAutosave';
import { useUpdateWorkflow } from '~/features/workflow/composables/useWorkflowApi';

export interface WorkflowSettingsAutosave {
  /** The last saved name and description; the breadcrumb and panel title show these. */
  savedName: Ref<string>;
  savedDescription: Ref<string>;
  nameDraft: Ref<string>;
  descriptionDraft: Ref<string>;
  /** `blocked` means the name is empty, so nothing is sent. */
  state: ComputedRef<WorkflowSaveState>;
  hasUnsavedChanges: ComputedRef<boolean>;
  /** Puts the saved name back when the draft name is empty, so the empty draft is dropped. */
  restoreEmptyName: () => void;
  /** Saves now when there is something to save. Resolves false when the draft could not be saved. */
  saveNow: () => Promise<boolean>;
}

/** Saves the name and description of one workflow after typing stops, debounced. */
export function useWorkflowSettingsAutosave(
  workflowId: MaybeRefOrGetter<string>,
  initial: { name: string; description: string },
  isActive: MaybeRefOrGetter<boolean>,
): WorkflowSettingsAutosave {
  const { mutateAsync: updateWorkflow } = useUpdateWorkflow({
    showSuccessToast: false,
  });

  const savedName = ref(initial.name);
  const savedDescription = ref(initial.description);
  const nameDraft = ref(initial.name);
  const descriptionDraft = ref(initial.description);
  const hasFailed = ref(false);
  const isSaving = ref(false);

  const trimmedName = computed(() => nameDraft.value.trim());
  const trimmedDescription = computed(() => descriptionDraft.value.trim());
  const hasUnsavedChanges = computed(
    () =>
      trimmedName.value !== savedName.value ||
      trimmedDescription.value !== savedDescription.value,
  );
  const hasValidName = computed(() => trimmedName.value !== '');

  // Saves run one after another so an older request can't land after a newer one.
  let queue: Promise<boolean> = Promise.resolve(true);

  async function saveCurrentDraft(): Promise<boolean> {
    if (!hasUnsavedChanges.value || !toValue(isActive)) {
      return true;
    }
    if (!hasValidName.value) {
      return false;
    }
    const name = trimmedName.value;
    const description = trimmedDescription.value;
    isSaving.value = true;
    try {
      await updateWorkflow({
        workflowId: toValue(workflowId),
        name,
        description,
      });
      savedName.value = name;
      savedDescription.value = description;
      hasFailed.value = false;
      return true;
    } catch {
      hasFailed.value = true;
      return false;
    } finally {
      isSaving.value = false;
    }
  }

  function saveNow(): Promise<boolean> {
    queue = queue.then(saveCurrentDraft);
    return queue;
  }

  function restoreEmptyName() {
    if (!hasValidName.value) {
      nameDraft.value = savedName.value;
    }
  }

  const saveSoon = useDebounceFn(saveNow, AUTOSAVE_DELAY_MS);

  const state = computed<WorkflowSaveState>(() => {
    if (!hasUnsavedChanges.value) {
      return isSaving.value ? 'saving' : 'saved';
    }
    if (!hasValidName.value) {
      return 'blocked';
    }
    return hasFailed.value && !isSaving.value ? 'failed' : 'saving';
  });

  watch([trimmedName, trimmedDescription], () => {
    hasFailed.value = false;
    saveSoon();
  });

  useEventListener(window, 'blur', saveNow);

  return {
    savedName,
    savedDescription,
    nameDraft,
    descriptionDraft,
    state,
    hasUnsavedChanges,
    restoreEmptyName,
    saveNow,
  };
}
