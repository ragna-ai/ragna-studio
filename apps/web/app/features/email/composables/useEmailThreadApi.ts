import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/vue-query';
import { toast } from '~/lib/toast';
import { emailKeys } from '~/features/email/composables/useEmailKeys';
import {
  deriveThreadSummaryPatch,
  patchThreadDetail,
  patchThreadInLists,
} from '~/features/email/lib/threads/email-thread-cache';
import type {
  EmailBulkTrashRequest,
  EmailBulkTrashResponse,
  EmailThreadActionResponse,
  EmailThreadDetailResponse,
  EmailThreadListFilters,
  EmailThreadListResponse,
} from '~/features/email/types';
import { toErrorMessage } from '~/lib/api-error';

const THREADS_PAGE_SIZE = 25;

export function useGetEmailThreads(
  filters: MaybeRefOrGetter<EmailThreadListFilters>,
  enabled: MaybeRefOrGetter<boolean> = true,
) {
  const { $api } = useNuxtApp();

  return useInfiniteQuery({
    queryKey: emailKeys.threads(filters),
    queryFn: ({ pageParam, signal }) => {
      const resolved = toValue(filters);
      return $api<EmailThreadListResponse>('/email/thread', {
        method: 'GET',
        query: {
          page: pageParam,
          limit: THREADS_PAGE_SIZE,
          folder: resolved.folder ?? undefined,
          categoryId: resolved.categoryId ?? undefined,
          labelId: resolved.labelId ?? undefined,
          unreadOnly: resolved.unreadOnly || undefined,
          starredOnly: resolved.starredOnly || undefined,
          dateFrom: resolved.dateFrom ?? undefined,
          dateTo: resolved.dateTo ?? undefined,
        },
        signal,
      });
    },
    initialPageParam: 1,
    getNextPageParam: (lastPage, allPages) =>
      lastPage.hasMore ? allPages.length + 1 : undefined,
    enabled: () => toValue(enabled),
  });
}

export function useGetEmailThread(threadId: MaybeRefOrGetter<string | null>) {
  const { $api } = useNuxtApp();
  return useQuery<EmailThreadDetailResponse>({
    queryKey: emailKeys.thread(threadId),
    queryFn: ({ signal }) =>
      $api<EmailThreadDetailResponse>(`/email/thread/${toValue(threadId)}`, {
        method: 'GET',
        signal,
      }),
    enabled: () => !!toValue(threadId),
  });
}

/** The full summary is patched, so a partial change on a multi-message thread stays accurate. */
function applyThreadActionSuccess(
  queryClient: ReturnType<typeof useQueryClient>,
  threadId: string,
  messages: EmailThreadActionResponse['messages'],
  leavesCurrentFolder: boolean,
): void {
  patchThreadDetail(queryClient, threadId, messages);
  if (leavesCurrentFolder) {
    patchThreadInLists(queryClient, threadId, { remove: true });
  } else if (messages.length > 0) {
    patchThreadInLists(
      queryClient,
      threadId,
      deriveThreadSummaryPatch(messages),
    );
  }
}

/** onSettled always re-syncs, so no snapshot rollback can clobber a background sync. */
export function useSetThreadArchived(
  filters: MaybeRefOrGetter<EmailThreadListFilters>,
) {
  const { $api } = useNuxtApp();
  const { t } = useI18n();
  const queryClient = useQueryClient();

  return useMutation<
    EmailThreadActionResponse,
    unknown,
    { threadId: string; archived: boolean }
  >({
    mutationFn: ({ threadId, archived }) =>
      $api<EmailThreadActionResponse>(`/email/thread/${threadId}/archive`, {
        method: 'POST',
        body: { archived },
      }),
    // Only archiving from the inbox removes a row, so only that is predicted.
    onMutate: ({ threadId, archived }) => {
      if (archived && toValue(filters).folder === 'inbox') {
        patchThreadInLists(queryClient, threadId, { remove: true });
      }
    },
    onError: (error) =>
      toast.error(toErrorMessage(error, t('email.toast.threadArchiveFailed'))),
    onSettled: (_data, _error, { threadId }) => {
      queryClient.invalidateQueries({ queryKey: ['email', 'threads'] });
      queryClient.invalidateQueries({ queryKey: emailKeys.thread(threadId) });
    },
  });
}

export function useSetThreadTrashed(
  filters: MaybeRefOrGetter<EmailThreadListFilters>,
) {
  const { $api } = useNuxtApp();
  const { t } = useI18n();
  const queryClient = useQueryClient();

  return useMutation<
    EmailThreadActionResponse,
    unknown,
    { threadId: string; trashed: boolean }
  >({
    mutationFn: ({ threadId, trashed }) =>
      $api<EmailThreadActionResponse>(`/email/thread/${threadId}/trash`, {
        method: 'POST',
        body: { trashed },
      }),
    // Untrashing can't be added optimistically elsewhere. The refetch does that.
    onMutate: ({ threadId, trashed }) => {
      const leavesCurrentView = trashed
        ? toValue(filters).folder !== 'trashed'
        : toValue(filters).folder === 'trashed';
      if (leavesCurrentView) {
        patchThreadInLists(queryClient, threadId, { remove: true });
      }
    },
    onError: (error, variables) =>
      toast.error(
        toErrorMessage(
          error,
          variables.trashed
            ? t('email.toast.threadTrashFailed')
            : t('email.toast.threadRestoreFailed'),
        ),
      ),
    onSettled: (_data, _error, { threadId }) => {
      queryClient.invalidateQueries({ queryKey: ['email', 'threads'] });
      queryClient.invalidateQueries({ queryKey: emailKeys.thread(threadId) });
    },
  });
}

export function useBulkTrashThreads(
  filters: MaybeRefOrGetter<EmailThreadListFilters>,
) {
  const { $api } = useNuxtApp();
  const { t } = useI18n();
  const queryClient = useQueryClient();

  return useMutation<EmailBulkTrashResponse, unknown, EmailBulkTrashRequest>({
    mutationFn: ({ threadIds }) =>
      $api<EmailBulkTrashResponse>('/email/thread/bulk/trash', {
        method: 'POST',
        body: { threadIds },
      }),
    onMutate: ({ threadIds }) => {
      if (toValue(filters).folder === 'trashed') return;
      for (const threadId of threadIds) {
        patchThreadInLists(queryClient, threadId, { remove: true });
      }
    },
    onError: (error) =>
      toast.error(toErrorMessage(error, t('email.toast.threadsTrashFailed'))),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['email', 'threads'] });
    },
  });
}

/** "Leaves Starred" comes from the response flags: other messages may still be starred. */
export function useSetThreadStarred(
  filters: MaybeRefOrGetter<EmailThreadListFilters>,
) {
  const { $api } = useNuxtApp();
  const { t } = useI18n();
  const queryClient = useQueryClient();

  return useMutation<
    EmailThreadActionResponse,
    unknown,
    { threadId: string; starred: boolean }
  >({
    mutationFn: ({ threadId, starred }) =>
      $api<EmailThreadActionResponse>(`/email/thread/${threadId}/star`, {
        method: 'POST',
        body: { starred },
      }),
    onSuccess: ({ messages }, { threadId }) => {
      const stillStarred = messages.some((message) => message.isStarred);
      applyThreadActionSuccess(
        queryClient,
        threadId,
        messages,
        toValue(filters).folder === 'starred' && !stillStarred,
      );
    },
    onError: (error) =>
      toast.error(toErrorMessage(error, t('email.toast.starFailed'))),
  });
}

export function useSetThreadRead() {
  const { $api } = useNuxtApp();
  const { t } = useI18n();
  const queryClient = useQueryClient();

  return useMutation<
    EmailThreadActionResponse,
    unknown,
    { threadId: string; read: boolean }
  >({
    mutationFn: ({ threadId, read }) =>
      $api<EmailThreadActionResponse>(`/email/thread/${threadId}/read`, {
        method: 'POST',
        body: { read },
      }),
    onSuccess: ({ messages }, { threadId }) => {
      applyThreadActionSuccess(queryClient, threadId, messages, false);
    },
    onError: (error) =>
      toast.error(toErrorMessage(error, t('email.toast.readStatusFailed'))),
  });
}
