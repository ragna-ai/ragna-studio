import type { QueryOptionOverrides } from '~/lib/query-options';
import { DEFAULT_LIST_PAGE_SIZE } from '~/lib/pagination-pages';
import { useQuery } from '@tanstack/vue-query';
import { useDebounceFn } from '@vueuse/core';
import { agentKeys } from '~/features/agent/composables/useAgentApi';
import type { AgentManyResponse } from '~/features/agent/types';

export default function useAgentList() {
  const { $api } = useNuxtApp();
  const activeWorkspaceId = useActiveWorkspaceId();

  // useState -> single shared instance keyed by name, so pagination/search is
  // owned once instead of per-caller (the old clustered composable gave each
  // caller its own independent state).
  const page = useState('agent-list:page', () => 1);
  const limit = useState('agent-list:limit', () => DEFAULT_LIST_PAGE_SIZE);
  const searchQuery = useState('agent-list:search', () => '');

  const setSearchQuery = useDebounceFn((newSearchQuery: string) => {
    searchQuery.value = newSearchQuery;
    page.value = 1; // reset to first page on a new search
  }, 300);

  function setPage(newPage: number) {
    page.value = newPage;
  }

  function useGetAllAgents(
    options: QueryOptionOverrides<AgentManyResponse> = {},
  ) {
    return useQuery<AgentManyResponse>({
      queryKey: agentKeys.list(activeWorkspaceId, page, limit, searchQuery),
      queryFn: ({ signal }) =>
        $api<AgentManyResponse>(`/workspace/${activeWorkspaceId.value}/agent`, {
          method: 'GET',
          query: {
            page: page.value,
            limit: limit.value,
            searchQuery: searchQuery.value,
          },
          signal,
        }),
      enabled: () => !!activeWorkspaceId.value,
      placeholderData: (prev: AgentManyResponse | undefined) => prev, // keep previous results while refetching
      ...options,
    });
  }

  return {
    page,
    limit,
    searchQuery,
    setPage,
    setSearchQuery,
    useGetAllAgents,
  };
}
