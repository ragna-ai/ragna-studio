import { useWorkspaceScopeStore } from '~/features/workspace/stores/workspacescope.store';

/**
 * Returns a function that opens a page of another workspace, also after the component is gone.
 * The workspace switcher would go to the start page instead.
 */
export function useOpenInWorkspace() {
  const { selectWorkspace } = useWorkspaceScopeStore();
  const localePath = useLocalePath();
  return (workspaceId: string, path: string) => {
    selectWorkspace(workspaceId);
    void navigateTo(localePath(path));
  };
}
