import type { Autosave } from '~/composables/autosave/autosave-queue';
import type { WorkflowDefinition } from '@repo/workflow';
import {
  requireActiveWorkspaceId,
  useAutosaveWorkflow,
} from '~/features/workflow/composables/useWorkflowApi';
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

/**
 * Saves the definition of one workflow after every change. `blocked` means
 * the draft has changes the API would reject, so nothing is sent.
 */
export function useWorkflowAutosave(
  workflowId: MaybeRefOrGetter<string>,
  definition: MaybeRefOrGetter<WorkflowDefinition>,
  canSave: MaybeRefOrGetter<boolean>,
): Autosave {
  const workspaceId = useActiveWorkspaceId();
  const { mutateAsync: updateWorkflow } = useAutosaveWorkflow(workflowId);

  const autosave = useAutosave({
    getValue: () => toValue(definition),
    save: (value) =>
      updateWorkflow({
        workspaceId: requireActiveWorkspaceId(workspaceId),
        workflowId: toValue(workflowId),
        definition: value,
      }),
    isUnchanged: (current, lastSaved) =>
      definitionKey(current) === definitionKey(lastSaved),
    canSave,
  });

  const currentKey = computed(() => definitionKey(toValue(definition)));
  watch(currentKey, autosave.markChanged);

  return autosave;
}
