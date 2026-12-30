import type { Autosave } from '~/composables/autosave/autosave-queue';
import type { WorkflowDefinition } from '@repo/workflow';
import {
  requireActiveWorkspaceId,
  useAutosaveWorkflow,
} from '~/features/workflow/composables/useWorkflowApi';
import { autosaveKeys } from '~/composables/autosave/autosave-keys';
import { useAutosave } from '~/composables/autosave/useAutosave';

/** Node positions are left out: the canvas lays steps out on its own. */
function definitionKey(definition: WorkflowDefinition): string {
  return JSON.stringify({
    nodes: definition.nodes.map((node) => ({ ...node, position: undefined })),
    edges: definition.edges,
  });
}

interface WorkflowAutosaveHandlers {
  getItemName: () => string;
  applyRestored: (definition: WorkflowDefinition) => void;
}

/** `blocked` means the API would reject the draft, so nothing is sent. */
export function useWorkflowAutosave(
  workflowId: MaybeRefOrGetter<string>,
  definition: MaybeRefOrGetter<WorkflowDefinition>,
  canSave: MaybeRefOrGetter<boolean>,
  { getItemName, applyRestored }: WorkflowAutosaveHandlers,
): Autosave {
  // Also used for a retry after the user switched to another workspace.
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
