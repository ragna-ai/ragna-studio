import type { Autosave } from '~/composables/autosave/autosave-queue';
import type { WorkflowDefinition } from '@repo/workflow';
import {
  requireActiveWorkspaceId,
  useAutosaveWorkflow,
} from '~/features/workflow/composables/useWorkflowApi';
import { autosaveKeys } from '~/composables/autosave/autosave-keys';
import { useAutosave } from '~/composables/autosave/useAutosave';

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

interface WorkflowAutosaveHandlers {
  getItemName: () => string;
  /** Puts steps that were left unsaved back on the canvas. */
  applyRestored: (definition: WorkflowDefinition) => void;
}

/**
 * Saves the definition of one workflow after every change. `blocked` means
 * the draft has changes the API would reject, so nothing is sent.
 */
export function useWorkflowAutosave(
  workflowId: MaybeRefOrGetter<string>,
  definition: MaybeRefOrGetter<WorkflowDefinition>,
  canSave: MaybeRefOrGetter<boolean>,
  { getItemName, applyRestored }: WorkflowAutosaveHandlers,
): Autosave {
  // The workflow's workspace, also for a retry after the user switched to another one.
  const workflowWorkspaceId = useActiveWorkspaceId().value;
  const { mutateAsync: updateWorkflow } = useAutosaveWorkflow(workflowId);

  const autosave = useAutosave({
    autosaveKey: autosaveKeys.workflowDefinition(toValue(workflowId)),
    getItemName,
    getValue: () => toValue(definition),
    save: (value) =>
      updateWorkflow({
        workspaceId: requireActiveWorkspaceId(workflowWorkspaceId),
        workflowId: toValue(workflowId),
        definition: value,
      }),
    isUnchanged: (current, lastSaved) =>
      definitionKey(current) === definitionKey(lastSaved),
    canSave,
  });

  // Before the watch, so restored steps don't count as an edit.
  if (autosave.restoredValue) {
    applyRestored(autosave.restoredValue);
  }

  const currentKey = computed(() => definitionKey(toValue(definition)));
  watch(currentKey, autosave.markChanged);

  return autosave;
}
