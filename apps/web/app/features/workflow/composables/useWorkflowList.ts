import type { QueryOptionOverrides } from '~/lib/query-options';
import { DEFAULT_LIST_PAGE_SIZE } from '~/lib/pagination-pages';
import { useQuery } from '@tanstack/vue-query';
import { workflowKeys } from '~/features/workflow/composables/useWorkflowApi';
import type { WorkflowManyResponse } from '~/features/workflow/types';

export default function useWorkflowList() {
  const { $api } = useNuxtApp();
  const activeWorkspaceId = useActiveWorkspaceId();

  // useState -> single shared instance keyed by name, so pagination is owned
  // once instead of per-caller.
  const page = useState('workflow-list:page', () => 1);
  const limit = useState('workflow-list:limit', () => DEFAULT_LIST_PAGE_SIZE);
  const sort = useState<'asc' | 'desc'>('workflow-list:sort', () => 'desc');

  function setPage(newPage: number) {
    page.value = newPage;
  }

  function useGetAllWorkflows(
    options: QueryOptionOverrides<WorkflowManyResponse> = {},
  ) {
    return useQuery<WorkflowManyResponse>({
      queryKey: workflowKeys.list(activeWorkspaceId, page, limit, sort),
      queryFn: ({ signal }) =>
        $api<WorkflowManyResponse>(
          `/workspace/${activeWorkspaceId.value}/workflow`,
          {
            method: 'GET',
            query: {
              page: page.value,
              limit: limit.value,
              sort: sort.value,
            },
            signal,
          },
        ),
      enabled: () => !!activeWorkspaceId.value,
      placeholderData: (prev: WorkflowManyResponse | undefined) => prev,
      ...options,
    });
  }

  return {
    page,
    limit,
    setPage,
    useGetAllWorkflows,
  };
}
