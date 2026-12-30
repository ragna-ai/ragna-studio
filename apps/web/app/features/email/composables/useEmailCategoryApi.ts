import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query';
import { toast } from '~/lib/toast';
import { emailKeys } from '~/features/email/composables/useEmailKeys';
import type {
  CreateEmailCategoryRequest,
  EmailCategory,
  EmailCategoryListResponse,
  EmailCategoryResponse,
} from '~/features/email/types';
import { revertCategoryChanges } from '~/features/email/lib/categories/category-changes';
import type { EmailCategoryChanges } from '~/features/email/lib/categories/category-changes';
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
    // Stays pending until the list holds the new category.
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: emailKeys.categories() }),
    onError: (error) => {
      toast.error(toErrorMessage(error, t('email.toast.categoryCreateFailed')));
    },
  });
}

interface UpdateEmailCategoryContext {
  previous?: EmailCategory;
}

/** Changes show at once and go back when the server refuses them. */
export function useUpdateEmailCategory(categoryId: string) {
  const { $api } = useNuxtApp();
  const { t } = useI18n();
  const queryClient = useQueryClient();

  function findCached(): EmailCategory | undefined {
    const cached = queryClient.getQueryData<EmailCategoryListResponse>(
      emailKeys.categories(),
    );
    return cached?.categories.find((category) => category.id === categoryId);
  }

  function writeCached(update: (category: EmailCategory) => EmailCategory) {
    queryClient.setQueryData<EmailCategoryListResponse>(
      emailKeys.categories(),
      (cached) =>
        cached && {
          categories: cached.categories.map((category) =>
            category.id === categoryId ? update(category) : category,
          ),
        },
    );
  }

  return useMutation<
    EmailCategoryResponse,
    unknown,
    EmailCategoryChanges,
    UpdateEmailCategoryContext
  >({
    mutationKey: emailKeys.categoryUpdate(),
    // One request at a time per category, so the server gets them in order.
    scope: { id: `email-category-update-${categoryId}` },
    mutationFn: (changes) =>
      $api<EmailCategoryResponse>(`/email/category/${categoryId}`, {
        method: 'PATCH',
        body: changes,
      }),
    onMutate: async (changes) => {
      await queryClient.cancelQueries({ queryKey: emailKeys.categories() });
      const previous = findCached();
      writeCached((category) => ({ ...category, ...changes }));
      return { previous };
    },
    onSuccess: () => {
      // Categories drive thread badges and filters too.
      queryClient.invalidateQueries({ queryKey: ['email', 'threads'] });
      queryClient.invalidateQueries({ queryKey: ['email', 'thread'] });
    },
    onError: (error, changes, context) => {
      const previous = context?.previous;
      if (previous) {
        writeCached((category) =>
          revertCategoryChanges(category, changes, previous),
        );
      }
      toast.error(toErrorMessage(error, t('email.toast.categoryUpdateFailed')));
    },
    onSettled: () => {
      // An earlier refetch would undo the changes that are still on their way.
      const pending = queryClient.isMutating({
        mutationKey: emailKeys.categoryUpdate(),
      });
      if (pending > 1) return;
      return queryClient.invalidateQueries({
        queryKey: emailKeys.categories(),
      });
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
    onSuccess: () => {
      // The last pending update refetches, see useUpdateEmailCategory.
      if (queryClient.isMutating({ mutationKey: emailKeys.categoryUpdate() })) {
        return;
      }
      return queryClient.invalidateQueries({
        queryKey: emailKeys.categories(),
      });
    },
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
    },
    onError: (error) => {
      toast.error(toErrorMessage(error, t('email.toast.categoryDeleteFailed')));
    },
  });
}
