import { useWorkspaceScopeStore } from '~/features/workspace/stores/workspacescope.store';

/** Works after the component is gone. The workspace switcher would go to the start page instead. */
export function useOpenInWorkspace() {
  const { selectWorkspace } = useWorkspaceScopeStore();
  const localePath = useLocalePath();
  return (workspaceId: string, path: string) => {
    selectWorkspace(workspaceId);
    void navigateTo(localePath(path));
  };
}
