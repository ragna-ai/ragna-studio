import type { Autosave } from '~/composables/autosave/autosave-queue';
import { useAutosave } from '~/composables/autosave/useAutosave';
import {
  requireActiveWorkspaceId,
  useAutosaveWorkflow,
} from '~/features/workflow/composables/useWorkflowApi';

interface WorkflowSettings {
  name: string;
  description: string;
}

export interface WorkflowSettingsAutosave extends Autosave {
  /** The last saved name and description; the breadcrumb and panel title show these. */
  savedName: Ref<string>;
  savedDescription: Ref<string>;
  nameDraft: Ref<string>;
  descriptionDraft: Ref<string>;
  /** Puts the saved name back when the draft name is empty, so the empty draft is dropped. */
  restoreEmptyName: () => void;
}

/** Saves the name and description of one workflow after typing stops. `blocked` means the name is empty. */
export function useWorkflowSettingsAutosave(
  workflowId: MaybeRefOrGetter<string>,
  initial: WorkflowSettings,
): WorkflowSettingsAutosave {
  const workspaceId = useActiveWorkspaceId();
  const { mutateAsync: updateWorkflow } = useAutosaveWorkflow(workflowId);

  const savedName = ref(initial.name);
  const savedDescription = ref(initial.description);
  const nameDraft = ref(initial.name);
  const descriptionDraft = ref(initial.description);

  const trimmedName = computed(() => nameDraft.value.trim());
  const trimmedDescription = computed(() => descriptionDraft.value.trim());
  const hasValidName = computed(() => trimmedName.value !== '');

  const autosave = useAutosave<WorkflowSettings>({
    getValue: () => ({
      name: trimmedName.value,
      description: trimmedDescription.value,
    }),
    save: async (settings) => {
      await updateWorkflow({
        workspaceId: requireActiveWorkspaceId(workspaceId),
        workflowId: toValue(workflowId),
        name: settings.name,
        description: settings.description,
      });
      savedName.value = settings.name;
      savedDescription.value = settings.description;
    },
    isUnchanged: (current, lastSaved) =>
      current.name === lastSaved.name &&
      current.description === lastSaved.description,
    canSave: hasValidName,
  });

  function restoreEmptyName() {
    if (!hasValidName.value) {
      nameDraft.value = savedName.value;
    }
  }

  watch([trimmedName, trimmedDescription], autosave.markChanged);

  return {
    ...autosave,
    savedName,
    savedDescription,
    nameDraft,
    descriptionDraft,
    restoreEmptyName,
  };
}
