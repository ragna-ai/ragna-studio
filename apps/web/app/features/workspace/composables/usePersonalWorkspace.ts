import { useGetWorkspaces } from '~/features/workspace/composables/useWorkspaceApi';

export function usePersonalWorkspace() {
  const activeWorkspaceId = useActiveWorkspaceId();
  const { data, isLoading } = useGetWorkspaces();

  const personalWorkspace = computed(() =>
    data.value?.workspaces.find(
      (workspace) => workspace.visibility === 'personal',
    ),
  );
  const personalWorkspaceId = computed(() => personalWorkspace.value?.id ?? '');
  const isPersonalActive = computed(
    () =>
      !!personalWorkspaceId.value &&
      personalWorkspaceId.value === activeWorkspaceId.value,
  );

  return {
    personalWorkspace,
    personalWorkspaceId,
    isPersonalActive,
    isLoading,
  };
}
