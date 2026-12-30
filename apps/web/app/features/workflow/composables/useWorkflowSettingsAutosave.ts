import { WORKFLOW_DESCRIPTION_MAX_LENGTH } from '@repo/utils/field-schemas';
import type { Autosave } from '~/composables/autosave/autosave-queue';
import { autosaveKeys } from '~/composables/autosave/autosave-keys';
import type { WorkflowSettings } from '~/composables/autosave/autosave-keys';
import { useAutosave } from '~/composables/autosave/useAutosave';
import {
  requireActiveWorkspaceId,
  useAutosaveWorkflow,
} from '~/features/workflow/composables/useWorkflowApi';

export interface WorkflowSettingsAutosave extends Autosave {
  /** The last saved name and description; the breadcrumb and panel title show these. */
  savedName: Ref<string>;
  savedDescription: Ref<string>;
  nameDraft: Ref<string>;
  descriptionDraft: Ref<string>;
  /** Why the draft can't be saved, undefined when it can. */
  invalidReason: ComputedRef<string | undefined>;
  /** Puts the saved name back when the draft name is empty, so the empty draft is dropped. */
  restoreEmptyName: () => void;
}

/** Saves the name and description of one workflow after typing stops. `blocked` means `invalidReason` is set. */
export function useWorkflowSettingsAutosave(
  workflowId: MaybeRefOrGetter<string>,
  initial: WorkflowSettings,
): WorkflowSettingsAutosave {
  // The workflow's workspace, also for a retry after the user switched to another one.
  const workflowWorkspaceId = useActiveWorkspaceId().value;
  const { n, t } = useI18n();
  const { mutateAsync: updateWorkflow } = useAutosaveWorkflow(workflowId);

  const savedName = ref(initial.name);
  const savedDescription = ref(initial.description);
  const nameDraft = ref(initial.name);
  const descriptionDraft = ref(initial.description);

  const trimmedName = computed(() => nameDraft.value.trim());
  const trimmedDescription = computed(() => descriptionDraft.value.trim());
  const hasName = computed(() => trimmedName.value !== '');
  const invalidReason = computed(() => {
    if (!hasName.value) return t('common.nameRequired');
    if (trimmedDescription.value.length > WORKFLOW_DESCRIPTION_MAX_LENGTH) {
      const max = n(WORKFLOW_DESCRIPTION_MAX_LENGTH);
      return `${t('common.description')}: ${t('common.maxLength', { max })}`;
    }
    return undefined;
  });

  const autosave = useAutosave<WorkflowSettings>({
    autosaveKey: autosaveKeys.workflowSettings(toValue(workflowId)),
    getItemName: () => savedName.value,
    getValue: () => ({
      name: trimmedName.value,
      description: trimmedDescription.value,
    }),
    save: async (settings) => {
      await updateWorkflow({
        workspaceId: requireActiveWorkspaceId(workflowWorkspaceId),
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
    canSave: () => invalidReason.value === undefined,
  });

  // Before the watch, so restored drafts don't count as an edit.
  if (autosave.restoredValue) {
    nameDraft.value = autosave.restoredValue.name;
    descriptionDraft.value = autosave.restoredValue.description;
  }

  function restoreEmptyName() {
    if (!hasName.value) {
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
    invalidReason,
    restoreEmptyName,
  };
}
