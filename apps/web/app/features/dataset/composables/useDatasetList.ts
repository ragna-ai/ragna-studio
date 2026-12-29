import type { QueryOptionOverrides } from '~/lib/query-options';
import { DEFAULT_LIST_PAGE_SIZE } from '~/lib/pagination-pages';
import { useQuery } from '@tanstack/vue-query';
import { datasetKeys } from '~/features/dataset/composables/useDatasetApi';
import type { DatasetManyResponse } from '~/features/dataset/types';

export default function useDatasetList() {
  const { $api } = useNuxtApp();
  const activeWorkspaceId = useActiveWorkspaceId();

  // useState -> single shared instance keyed by name, so pagination is owned
  // once instead of per-caller.
  const page = useState('dataset-list:page', () => 1);
  const limit = useState('dataset-list:limit', () => DEFAULT_LIST_PAGE_SIZE);

  function setPage(newPage: number) {
    page.value = newPage;
  }

  function useGetAllDatasets(
    options: QueryOptionOverrides<DatasetManyResponse> = {},
  ) {
    return useQuery<DatasetManyResponse>({
      queryKey: datasetKeys.list(activeWorkspaceId, page, limit),
      queryFn: ({ signal }) =>
        $api<DatasetManyResponse>(
          `/workspace/${toValue(activeWorkspaceId)}/dataset`,
          {
            method: 'GET',
            query: {
              page: page.value,
              limit: limit.value,
            },
            signal,
          },
        ),
      enabled: () => !!toValue(activeWorkspaceId),
      placeholderData: (prev: DatasetManyResponse | undefined) => prev,
      ...options,
    });
  }

  return {
    page,
    limit,
    setPage,
    useGetAllDatasets,
  };
}
