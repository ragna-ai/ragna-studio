import type { QueryOptionOverrides } from '~/lib/query-options';
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query';
import { toast } from '~/lib/toast';
import type {
  CreateWorkspaceInput,
  WorkspaceManyResponse,
  WorkspaceResponse,
} from '~/features/workspace/types';
import { toErrorMessage } from '~/lib/api-error';

export const workspaceKeys = {
  all: ['workspaces'] as const,
  list: () => ['workspaces', 'list'] as const,
};

export function useGetWorkspaces(
  options: QueryOptionOverrides<WorkspaceManyResponse> = {},
) {
  const { $api } = useNuxtApp();
  return useQuery<WorkspaceManyResponse>({
    queryKey: workspaceKeys.list(),
    queryFn: ({ signal }) =>
      $api<WorkspaceManyResponse>('/workspace', { method: 'GET', signal }),
    ...options,
  });
}

export function useCreateWorkspace() {
  const { $api } = useNuxtApp();
  const queryClient = useQueryClient();
  const { t } = useI18n();
  return useMutation<WorkspaceResponse, unknown, CreateWorkspaceInput>({
    mutationFn: ({ name, visibility, memberUserIds }) =>
      $api<WorkspaceResponse>('/workspace', {
        method: 'POST',
        body: { name, visibility, memberUserIds },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: workspaceKeys.all });
      toast.success(t('workspace.toast.createSuccess'));
    },
    onError: () => {
      toast.error(t('workspace.toast.createError'));
    },
  });
}

interface RenameWorkspaceVariables {
  workspaceId: string;
  name: string;
}

export function useRenameWorkspace() {
  const { $api } = useNuxtApp();
  const queryClient = useQueryClient();
  const { t } = useI18n();
  return useMutation<WorkspaceResponse, unknown, RenameWorkspaceVariables>({
    mutationFn: ({ workspaceId, name }) =>
      $api<WorkspaceResponse>(`/workspace/${workspaceId}`, {
        method: 'PATCH',
        body: { name },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: workspaceKeys.all });
      toast.success(t('workspace.toast.renameSuccess'));
    },
    onError: () => {
      toast.error(t('workspace.toast.renameError'));
    },
  });
}

export function useDeleteWorkspace() {
  const { $api } = useNuxtApp();
  const queryClient = useQueryClient();
  const { t } = useI18n();
  return useMutation<void, unknown, string>({
    mutationFn: (workspaceId) =>
      $api<void>(`/workspace/${workspaceId}`, { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: workspaceKeys.all });
      toast.success(t('workspace.toast.deleteSuccess'));
    },
    onError: (error) => {
      // The API answers with a readable message (e.g. a personal workspace can't be deleted).
      toast.error(toErrorMessage(error, t('workspace.toast.deleteError')));
    },
  });
}
