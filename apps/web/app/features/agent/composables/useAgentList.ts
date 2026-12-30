import type { QueryOptionOverrides } from '~/lib/query-options';
import { DEFAULT_LIST_PAGE_SIZE } from '~/lib/pagination-pages';
import { useQuery } from '@tanstack/vue-query';
import { useDebounceFn } from '@vueuse/core';
import { agentKeys } from '~/features/agent/composables/useAgentApi';
import type { AgentManyResponse } from '~/features/agent/types';

export default function useAgentList() {
  const { $api } = useNuxtApp();
  const activeWorkspaceId = useActiveWorkspaceId();

  // Shared, so every caller sees the same page and search.
  const page = useState('agent-list:page', () => 1);
  const limit = useState('agent-list:limit', () => DEFAULT_LIST_PAGE_SIZE);
  const searchQuery = useState('agent-list:search', () => '');

  const setSearchQuery = useDebounceFn((newSearchQuery: string) => {
    searchQuery.value = newSearchQuery;
    page.value = 1;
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
      placeholderData: (prev: AgentManyResponse | undefined) => prev,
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
