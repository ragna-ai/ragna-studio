import { useQuery } from '@tanstack/vue-query';
import { chatKeys } from '~/features/chat/composables/useChatApi';
import type { ChatAgent } from '~/features/chat/types';

/** The API's own floor: pg_trgm needs 3-char trigrams. */
export const CHAT_SEARCH_MIN_QUERY_LENGTH = 3;

export interface ChatSearchSnippet {
  messageId: string;
  snippet: string;
}

export interface ChatSearchResult {
  id: string;
  title: string;
  titleMatched: boolean;
  updatedAt: string;
  agent: ChatAgent;
  messageSnippets: ChatSearchSnippet[];
}

export interface ChatSearchResponse {
  results: ChatSearchResult[];
  totalCount: number;
}

const EMPTY_CHAT_SEARCH_RESPONSE: ChatSearchResponse = {
  results: [],
  totalCount: 0,
};

interface ChatSearchParams {
  query: MaybeRefOrGetter<string>;
  page: MaybeRefOrGetter<number>;
  limit: MaybeRefOrGetter<number>;
  snippetsPerChat: MaybeRefOrGetter<number>;
  caseSensitive: MaybeRefOrGetter<boolean>;
}

export function useChatSearchApi({
  query,
  page,
  limit,
  snippetsPerChat,
  caseSensitive,
}: ChatSearchParams) {
  const { $api } = useNuxtApp();
  const workspaceId = useActiveWorkspaceId();

  return useQuery<ChatSearchResponse>({
    queryKey: chatKeys.search(
      workspaceId,
      query,
      page,
      limit,
      snippetsPerChat,
      caseSensitive,
    ),
    queryFn: ({ signal }) =>
      $api<ChatSearchResponse>(
        `/workspace/${toValue(workspaceId)}/chat/search`,
        {
          method: 'GET',
          query: {
            q: toValue(query),
            page: toValue(page),
            limit: toValue(limit),
            snippetsPerChat: toValue(snippetsPerChat),
            caseSensitive: toValue(caseSensitive),
          },
          signal,
        },
      ),
    enabled: () =>
      !!toValue(workspaceId) &&
      toValue(query).trim().length >= CHAT_SEARCH_MIN_QUERY_LENGTH,
    // Not below the threshold, where `prev` would be stale and never refetched.
    placeholderData: (prev: ChatSearchResponse | undefined) =>
      toValue(query).trim().length >= CHAT_SEARCH_MIN_QUERY_LENGTH
        ? prev
        : EMPTY_CHAT_SEARCH_RESPONSE,
  });
}
