import { useDebounceFn, useEventListener } from '@vueuse/core';
import type { WorkflowDefinition } from '@repo/workflow';
import { useUpdateWorkflow } from '~/features/workflow/composables/useWorkflowApi';

export const AUTOSAVE_DELAY_MS = 800;

export type WorkflowSaveState = 'saved' | 'saving' | 'failed' | 'blocked';

export interface WorkflowAutosave {
  /**
   * `saving` covers the wait for the debounce too. `blocked` means the draft
   * has changes the API would reject, so nothing is sent.
   */
  state: ComputedRef<WorkflowSaveState>;
  hasUnsavedChanges: ComputedRef<boolean>;
  /** Saves now when there is something to save. Resolves false when the draft could not be saved. */
  saveNow: () => Promise<boolean>;
}

/**
 * The steps and connections only. Node positions are left out: the canvas
 * lays steps out on its own, so a moved step is no change.
 */
function definitionKey(definition: WorkflowDefinition): string {
  return JSON.stringify({
    nodes: definition.nodes.map((node) => ({ ...node, position: undefined })),
    edges: definition.edges,
  });
}

/** Saves the definition of one workflow after every change, debounced. */
export function useWorkflowAutosave(
  workflowId: MaybeRefOrGetter<string>,
  definition: MaybeRefOrGetter<WorkflowDefinition>,
  canSave: MaybeRefOrGetter<boolean>,
): WorkflowAutosave {
  const { mutateAsync: updateWorkflow } = useUpdateWorkflow({
    showSuccessToast: false,
  });

  const currentKey = computed(() => definitionKey(toValue(definition)));
  const savedKey = ref(currentKey.value);
  const hasFailed = ref(false);
  const isSaving = ref(false);
  const hasUnsavedChanges = computed(() => currentKey.value !== savedKey.value);

  // Saves run one after another so an older request can't land after a newer one.
  let queue: Promise<boolean> = Promise.resolve(true);

  async function saveCurrentDefinition(): Promise<boolean> {
    if (!hasUnsavedChanges.value) {
      return true;
    }
    if (!toValue(canSave)) {
      return false;
    }
    const keyBeingSaved = currentKey.value;
    isSaving.value = true;
    try {
      await updateWorkflow({
        workflowId: toValue(workflowId),
        definition: toValue(definition),
      });
      savedKey.value = keyBeingSaved;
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
    queue = queue.then(saveCurrentDefinition);
    return queue;
  }

  const saveSoon = useDebounceFn(saveNow, AUTOSAVE_DELAY_MS);

  const state = computed<WorkflowSaveState>(() => {
    if (!hasUnsavedChanges.value) {
      return isSaving.value ? 'saving' : 'saved';
    }
    if (!toValue(canSave)) {
      return 'blocked';
    }
    return hasFailed.value && !isSaving.value ? 'failed' : 'saving';
  });

  watch(currentKey, () => {
    hasFailed.value = false;
    saveSoon();
  });

  // Typing into a field and switching windows must not lose the last edit.
  useEventListener(window, 'blur', saveNow);

  return { state, hasUnsavedChanges, saveNow };
}
