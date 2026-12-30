import type { HomeOverviewResponse } from '~/features/home/types';

export function homeOverviewKey(
  workspaceId: string | null | undefined,
): string {
  return `home-overview-${workspaceId}`;
}

export function useHomeOverview() {
  const workspaceId = useActiveWorkspaceId();

  return useApiFetch<HomeOverviewResponse>(
    () => `/workspace/${workspaceId.value}/overview`,
    {
      key: () => homeOverviewKey(workspaceId.value),
      watch: [workspaceId],
      // The store may still be hydrating, so there is no workspace id yet.
      enabled: () => !!workspaceId.value,
    },
  );
}
