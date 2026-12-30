import { useWorkspaceScopeStore } from '~/features/workspace/stores/workspacescope.store';

export function useActiveWorkspaceId() {
  return storeToRefs(useWorkspaceScopeStore()).activeWorkspaceId;
}
