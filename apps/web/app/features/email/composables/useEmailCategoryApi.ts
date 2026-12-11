import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query';
import { toast } from '~/lib/toast';
import { emailKeys } from '~/features/email/composables/useEmailKeys';
import type {
  CreateEmailCategoryRequest,
  EmailCategoryListResponse,
  EmailCategoryResponse,
  UpdateEmailCategoryRequest,
} from '~/features/email/types';
import { toErrorMessage } from '~/lib/api-error';
import { autosaveMutationOptions } from '~/composables/autosave/autosave-queue';

/** [GET] /email/category */
export function useGetEmailCategories() {
  const { $api } = useNuxtApp();
  return useQuery<EmailCategoryListResponse>({
    queryKey: emailKeys.categories(),
    queryFn: ({ signal }) =>
      $api<EmailCategoryListResponse>('/email/category', {
        method: 'GET',
        signal,
      }),
  });
}

export function useCreateEmailCategory() {
  const { $api } = useNuxtApp();
  const { t } = useI18n();
  const queryClient = useQueryClient();
  return useMutation<
    EmailCategoryResponse,
    unknown,
    CreateEmailCategoryRequest
  >({
    mutationFn: (body) =>
      $api<EmailCategoryResponse>('/email/category', { method: 'POST', body }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: emailKeys.categories() });
      toast.success(t('email.toast.categoryCreated'));
    },
    onError: (error) => {
      toast.error(toErrorMessage(error, t('email.toast.categoryCreateFailed')));
    },
  });
}

interface UpdateEmailCategoryVariables extends UpdateEmailCategoryRequest {
  categoryId: string;
}

export function useUpdateEmailCategory() {
  const { $api } = useNuxtApp();
  const { t } = useI18n();
  const queryClient = useQueryClient();
  return useMutation<
    EmailCategoryResponse,
    unknown,
    UpdateEmailCategoryVariables
  >({
    mutationFn: ({ categoryId, ...body }) =>
      $api<EmailCategoryResponse>(`/email/category/${categoryId}`, {
        method: 'PATCH',
        body,
      }),
    onSuccess: () => {
      // Categories drive thread badges/filters too, not just the settings
      // list, so a broad invalidation keeps both in sync.
      queryClient.invalidateQueries({ queryKey: emailKeys.categories() });
      queryClient.invalidateQueries({ queryKey: ['email', 'threads'] });
      queryClient.invalidateQueries({ queryKey: ['email', 'thread'] });
    },
    onError: (error) => {
      toast.error(toErrorMessage(error, t('email.toast.categoryUpdateFailed')));
    },
  });
}

interface AutosaveEmailCategoryDescriptionVariables {
  categoryId: string;
  description: string;
}

/** Description update for the row autosave. Failures are retried and reported by `useAutosave`, not toasted here. */
export function useAutosaveEmailCategoryDescription(
  categoryId: MaybeRef<string>,
) {
  const { $api } = useNuxtApp();
  const queryClient = useQueryClient();
  return useMutation<
    EmailCategoryResponse,
    unknown,
    AutosaveEmailCategoryDescriptionVariables
  >({
    ...autosaveMutationOptions('email-category', categoryId, () =>
      emailKeys.categories(),
    ),
    mutationFn: ({ categoryId, description }) =>
      $api<EmailCategoryResponse>(`/email/category/${categoryId}`, {
        method: 'PATCH',
        body: { description },
      }),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: emailKeys.categories() }),
  });
}

export function useDeleteEmailCategory() {
  const { $api } = useNuxtApp();
  const { t } = useI18n();
  const queryClient = useQueryClient();
  return useMutation<void, unknown, string>({
    mutationFn: (categoryId) =>
      $api<void>(`/email/category/${categoryId}`, { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: emailKeys.categories() });
      queryClient.invalidateQueries({ queryKey: ['email', 'threads'] });
      toast.success(t('email.toast.categoryDeleted'));
    },
    onError: (error) => {
      toast.error(toErrorMessage(error, t('email.toast.categoryDeleteFailed')));
    },
  });
}
