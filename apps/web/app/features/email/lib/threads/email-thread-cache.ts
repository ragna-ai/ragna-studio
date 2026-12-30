import type { InfiniteData, QueryClient } from '@tanstack/vue-query';
import { emailKeys } from '~/features/email/composables/useEmailKeys';
import type {
  EmailMessageActionRow,
  EmailMessageDetail,
  EmailThreadDetailResponse,
  EmailThreadListResponse,
  EmailThreadSummary,
} from '~/features/email/types';

// Action responses carry the updated rows, so every cached view is patched instead of refetched.

const THREADS_QUERY_PREFIX = ['email', 'threads'];

/** Never needs `body`, so action rows satisfy it too. */
type ThreadSummarySource = Pick<
  EmailMessageDetail,
  'labelIds' | 'isUnread' | 'isStarred' | 'categoryId'
>;

/** Mirrors the API's thread summary rule. */
export function deriveThreadSummaryPatch(
  messages: ThreadSummarySource[],
): Pick<
  EmailThreadSummary,
  'labelIds' | 'isUnread' | 'isStarred' | 'categoryId' | 'messageCount'
> {
  return {
    labelIds: Array.from(
      new Set(messages.flatMap((message) => message.labelIds)),
    ),
    isUnread: messages.some((message) => message.isUnread),
    isStarred: messages.some((message) => message.isStarred),
    categoryId:
      messages.findLast((message) => message.categoryId !== null)?.categoryId ??
      null,
    messageCount: messages.length,
  };
}

export function patchThreadInLists(
  queryClient: QueryClient,
  threadId: string,
  patch: Partial<EmailThreadSummary> | { remove: true },
): void {
  queryClient.setQueriesData<InfiniteData<EmailThreadListResponse>>(
    { queryKey: THREADS_QUERY_PREFIX },
    (old) => {
      if (!old) return old;
      return {
        ...old,
        pages: old.pages.map((page) => ({
          ...page,
          threads:
            'remove' in patch
              ? page.threads.filter((thread) => thread.id !== threadId)
              : page.threads.map((thread) =>
                  thread.id === threadId ? { ...thread, ...patch } : thread,
                ),
        })),
      };
    },
  );
}

/** Merges field by field: action rows have no `body`, so replacing the message would drop it. */
export function patchThreadDetail(
  queryClient: QueryClient,
  threadId: string,
  updatedMessages: EmailMessageActionRow[],
): EmailMessageDetail[] | null {
  let mergedMessages: EmailMessageDetail[] | null = null;

  queryClient.setQueryData<EmailThreadDetailResponse>(
    emailKeys.thread(threadId),
    (old) => {
      if (!old) return old;
      mergedMessages = old.messages.map((message) => {
        const updated = updatedMessages.find(
          (candidate) => candidate.id === message.id,
        );
        return updated ? { ...message, ...updated } : message;
      });
      return {
        thread: { ...old.thread, ...deriveThreadSummaryPatch(mergedMessages) },
        messages: mergedMessages,
      };
    },
  );

  return mergedMessages;
}
