import { defineStore } from 'pinia';
import type { Workspace } from '~/features/workspace/types';

/** UI state only, never a security boundary. */
export const useWorkspaceScopeStore = defineStore('workspace-scope', () => {
  // '' means not selected yet. No cross-tab sync: it must not swap the workspace under another tab.
  const activeWorkspaceId = useLocalStorage('workspace-scope', '', {
    listenToStorageChanges: false,
  });

  function selectWorkspace(workspaceId: string) {
    activeWorkspaceId.value = workspaceId;
  }

  function isActive(workspaceId: string) {
    return activeWorkspaceId.value === workspaceId;
  }

  /** The store never fetches the list, so callers run this after loading it. */
  function ensureActiveWorkspace(workspaces: Workspace[]) {
    if (workspaces.length === 0) return;
    const isStillValid = workspaces.some(
      (workspace) => workspace.id === activeWorkspaceId.value,
    );
    if (isStillValid) return;
    const fallbackWorkspace = workspaces[0];
    if (!fallbackWorkspace) return;
    activeWorkspaceId.value = fallbackWorkspace.id;
  }

  return {
    activeWorkspaceId,
    selectWorkspace,
    isActive,
    ensureActiveWorkspace,
  };
});
