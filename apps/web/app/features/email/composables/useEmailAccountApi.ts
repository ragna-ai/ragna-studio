import type { QueryOptionOverrides } from '~/lib/query-options';
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query';
import { toast } from '~/lib/toast';
import { emailKeys } from '~/features/email/composables/useEmailKeys';
import {
  accountSyncRefetchIntervalMs,
  startAccountSyncForcePoll,
} from '~/features/email/lib/email-account-sync-poll';
import type {
  EmailAccount,
  EmailAccountStatusResponse,
  UpdateEmailAccountSettingsRequest,
} from '~/features/email/types';
import { toErrorMessage } from '~/lib/api-error';

interface UpdateEmailAccountSettingsResponse {
  account: EmailAccountStatusResponse['account'];
}

interface SyncEmailAccountResponse {
  account: EmailAccount;
}

/** The worker flips syncState, so polling is the only way to see a sync settle. */
export function useGetEmailAccount(
  options: QueryOptionOverrides<EmailAccountStatusResponse> = {},
) {
  const { $api } = useNuxtApp();
  return useQuery<EmailAccountStatusResponse>({
    queryKey: emailKeys.account(),
    queryFn: ({ signal }) =>
      $api<EmailAccountStatusResponse>('/email/account', {
        method: 'GET',
        signal,
      }),
    refetchInterval: (query) =>
      accountSyncRefetchIntervalMs(
        query.state.data?.account?.syncState,
        query.state.data?.account?.lastSyncedAt,
      ),
    ...options,
  });
}

export function useUpdateEmailAccountSettings() {
  const { $api } = useNuxtApp();
  const { t } = useI18n();
  const queryClient = useQueryClient();
  return useMutation<
    UpdateEmailAccountSettingsResponse,
    unknown,
    UpdateEmailAccountSettingsRequest
  >({
    mutationFn: (body) =>
      $api<UpdateEmailAccountSettingsResponse>('/email/account/settings', {
        method: 'PATCH',
        body,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: emailKeys.account() });
    },
    onError: (error) => {
      toast.error(toErrorMessage(error, t('email.toast.settingsUpdateFailed')));
    },
  });
}

/** The 202 is an enqueue-time snapshot, so the forced poll covers the gap until the sync settles. */
export function useSyncEmailAccount() {
  const { $api } = useNuxtApp();
  const { t } = useI18n();
  const queryClient = useQueryClient();
  return useMutation<SyncEmailAccountResponse, unknown, void>({
    mutationFn: () =>
      $api<SyncEmailAccountResponse>('/email/account/sync', { method: 'POST' }),
    onSuccess: ({ account }) => {
      // Before setQueryData: the cache write re-evaluates refetchInterval synchronously.
      startAccountSyncForcePoll(account.lastSyncedAt);
      queryClient.setQueryData<EmailAccountStatusResponse>(
        emailKeys.account(),
        (old) => ({
          connected: old?.connected ?? true,
          account,
        }),
      );
    },
    onError: (error) => {
      toast.error(toErrorMessage(error, t('email.toast.syncStartFailed')));
    },
  });
}

export function useDisconnectEmailAccount() {
  const { $api } = useNuxtApp();
  const { t } = useI18n();
  const queryClient = useQueryClient();
  return useMutation<void, unknown, void>({
    mutationFn: () =>
      $api<void>('/email/account/disconnect', { method: 'POST' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['email'] });
      toast.success(t('email.toast.mailboxDisconnected'));
    },
    onError: (error) => {
      toast.error(
        toErrorMessage(error, t('email.toast.mailboxDisconnectFailed')),
      );
    },
  });
}
