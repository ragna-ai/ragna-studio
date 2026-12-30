import type { QueryOptionOverrides } from '~/lib/query-options';
import { useQuery, useQueryClient } from '@tanstack/vue-query';
import type {
  CreditBalanceResponse,
  CreditUsageManyResponse,
} from '~/features/credit/types';

/** Credits belong to the user, not a workspace, so no workspaceId. */
export const creditKeys = {
  balance: () => ['credits', 'balance'] as const,
  usage: (
    page: MaybeRefOrGetter<number>,
    limit: MaybeRefOrGetter<number>,
    sort: MaybeRefOrGetter<'asc' | 'desc'>,
  ) => ['credits', 'usage', page, limit, sort] as const,
};

/** `staleTime: Infinity`: only `useInvalidateCreditBalance()` refetches it. */
export function useGetCreditBalance(
  options: QueryOptionOverrides<CreditBalanceResponse> = {},
) {
  const { $api } = useNuxtApp();
  return useQuery<CreditBalanceResponse>({
    queryKey: creditKeys.balance(),
    queryFn: ({ signal }) =>
      $api<CreditBalanceResponse>('/credit/balance', {
        method: 'GET',
        signal,
      }),
    staleTime: Infinity,
    ...options,
  });
}

export function useInvalidateCreditBalance() {
  const queryClient = useQueryClient();
  return () =>
    queryClient.invalidateQueries({ queryKey: creditKeys.balance() });
}

export function useGetCreditUsage(
  page: MaybeRefOrGetter<number>,
  limit: MaybeRefOrGetter<number>,
  sort: MaybeRefOrGetter<'asc' | 'desc'> = 'desc',
  options: QueryOptionOverrides<CreditUsageManyResponse> = {},
) {
  const { $api } = useNuxtApp();
  return useQuery<CreditUsageManyResponse>({
    queryKey: creditKeys.usage(page, limit, sort),
    queryFn: ({ signal }) =>
      $api<CreditUsageManyResponse>('/credit/usage', {
        method: 'GET',
        query: {
          page: toValue(page),
          limit: toValue(limit),
          sort: toValue(sort),
        },
        signal,
      }),
    placeholderData: (prev: CreditUsageManyResponse | undefined) => prev,
    ...options,
  });
}
