import type { QueryOptionOverrides } from '~/lib/query-options';
import { DEFAULT_LIST_PAGE_SIZE } from '~/lib/pagination-pages';
import { useQuery } from '@tanstack/vue-query';
import {
  chatKeys,
  type ChatHistoryResponse,
} from '~/features/chat/composables/useChatApi';

export default function useChatList() {
  const { $api } = useNuxtApp();
  const workspaceId = useActiveWorkspaceId();

  // Shared, so every caller sees the same page.
  const page = useState('chat-list:page', () => 1);
  const limit = useState('chat-list:limit', () => DEFAULT_LIST_PAGE_SIZE);

  function setPage(newPage: number) {
    page.value = newPage;
  }

  function useGetAllChats(
    options: QueryOptionOverrides<ChatHistoryResponse> = {},
  ) {
    return useQuery<ChatHistoryResponse>({
      queryKey: chatKeys.list(workspaceId, page, limit),
      queryFn: ({ signal }) =>
        $api<ChatHistoryResponse>(`/workspace/${toValue(workspaceId)}/chat`, {
          method: 'GET',
          query: {
            page: page.value,
            limit: limit.value,
          },
          signal,
        }),
      enabled: () => !!toValue(workspaceId),
      placeholderData: (prev: ChatHistoryResponse | undefined) => prev,
      ...options,
    });
  }

  return {
    page,
    limit,
    setPage,
    useGetAllChats,
  };
}
