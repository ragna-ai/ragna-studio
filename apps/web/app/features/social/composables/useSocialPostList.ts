import type { QueryOptionOverrides } from '~/lib/query-options';
import { DEFAULT_LIST_PAGE_SIZE } from '~/lib/pagination-pages';
import { useQuery } from '@tanstack/vue-query';
import { socialPostKeys } from '~/features/social/composables/useSocialPostApi';
import type { SocialPostManyResponse } from '~/features/social/composables/useSocialPostApi';

export default function useSocialPostList() {
  const { $api } = useNuxtApp();
  const activeWorkspaceId = useActiveWorkspaceId();

  // useState -> single shared instance keyed by name, so pagination is owned
  // once instead of per-caller.
  const page = useState('social-post-list:page', () => 1);
  const limit = useState(
    'social-post-list:limit',
    () => DEFAULT_LIST_PAGE_SIZE,
  );

  function setPage(newPage: number) {
    page.value = newPage;
  }

  function useGetAllSocialPosts(
    options: QueryOptionOverrides<SocialPostManyResponse> = {},
  ) {
    return useQuery<SocialPostManyResponse>({
      queryKey: socialPostKeys.list(activeWorkspaceId, page, limit),
      queryFn: ({ signal }) =>
        $api<SocialPostManyResponse>(
          `/workspace/${activeWorkspaceId.value}/social-post`,
          {
            method: 'GET',
            query: {
              page: page.value,
              limit: limit.value,
            },
            signal,
          },
        ),
      enabled: () => !!activeWorkspaceId.value,
      placeholderData: (prev: SocialPostManyResponse | undefined) => prev,
      ...options,
    });
  }

  return {
    page,
    limit,
    setPage,
    useGetAllSocialPosts,
  };
}
