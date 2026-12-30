import type { QueryOptionOverrides } from '~/lib/query-options';
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query';
import type { UseQueryOptions } from '@tanstack/vue-query';
import { toast } from '~/lib/toast';
import type {
  CreateWorkflowRequest,
  UpdateWorkflowRequest,
  WorkflowResponse,
  WorkflowRunManyResponse,
  WorkflowRunResponse,
} from '~/features/workflow/types';
import { toErrorMessage } from '~/lib/api-error';
import type { ApiFetch } from '~/lib/api-fetch';
import { autosaveMutationOptions } from '~/composables/autosave/autosave-queue';

type WorkspaceId = MaybeRefOrGetter<string>;

export const workflowKeys = {
  all: (workspaceId: WorkspaceId) => ['workflows', workspaceId] as const,
  list: (
    workspaceId: WorkspaceId,
    page: MaybeRefOrGetter<number>,
    limit: MaybeRefOrGetter<number>,
    sort: MaybeRefOrGetter<string>,
  ) => ['workflows', workspaceId, 'list', page, limit, sort] as const,
  detail: (workspaceId: WorkspaceId, workflowId: MaybeRefOrGetter<string>) =>
    ['workflows', workspaceId, 'detail', workflowId] as const,
  runs: (workspaceId: WorkspaceId, workflowId: MaybeRefOrGetter<string>) =>
    ['workflows', workspaceId, 'detail', workflowId, 'runs'] as const,
  run: (
    workspaceId: WorkspaceId,
    workflowId: MaybeRefOrGetter<string>,
    runId: MaybeRefOrGetter<string>,
  ) => ['workflows', workspaceId, 'detail', workflowId, 'runs', runId] as const,
};

function workflowDetailQueryOptions(
  api: ApiFetch,
  workspaceId: WorkspaceId,
  workflowId: MaybeRefOrGetter<string>,
): UseQueryOptions<WorkflowResponse> {
  return {
    queryKey: workflowKeys.detail(workspaceId, workflowId),
    queryFn: ({ signal }) =>
      api<WorkflowResponse>(
        `/workspace/${toValue(workspaceId)}/workflow/${toValue(workflowId)}`,
        {
          method: 'GET',
          signal,
        },
      ),
  };
}

export function useGetWorkflow(
  workflowId: MaybeRefOrGetter<string>,
  options: QueryOptionOverrides<WorkflowResponse> = {},
) {
  const { $api } = useNuxtApp();
  const workspaceId = useActiveWorkspaceId();
  return useQuery<WorkflowResponse>({
    ...workflowDetailQueryOptions($api, workspaceId, workflowId),
    enabled: () => !!toValue(workspaceId) && !!toValue(workflowId),
    ...options,
  });
}

/** Returns a function that warms the cache with a workflow's detail. */
export function usePrefetchWorkflow() {
  const { $api } = useNuxtApp();
  const workspaceId = useActiveWorkspaceId();
  const prefetchRecord = usePrefetchRecord();
  return (workflowId: string) => {
    if (!workspaceId.value) return;
    prefetchRecord(
      workflowId,
      workflowDetailQueryOptions($api, workspaceId, workflowId),
    );
  };
}

export function useCreateWorkflow() {
  const { $api } = useNuxtApp();
  const { t } = useI18n();
  const workspaceId = useActiveWorkspaceId();
  const queryClient = useQueryClient();
  return useMutation<WorkflowResponse, unknown, CreateWorkflowRequest>({
    mutationFn: (body) =>
      $api<WorkflowResponse>(`/workspace/${toValue(workspaceId)}/workflow`, {
        method: 'POST',
        body,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: workflowKeys.all(workspaceId),
      });
      toast.success(t('workflow.toast.created'));
    },
    onError: (error) => {
      toast.error(toErrorMessage(error, t('workflow.toast.createFailed')));
    },
  });
}

interface UpdateWorkflowVariables extends UpdateWorkflowRequest {
  workflowId: string;
}

interface UpdateWorkflowOptions {
  /** Autosave turns this off: a toast on every save would be noise. */
  showSuccessToast?: boolean;
}

export function useUpdateWorkflow({
  showSuccessToast = true,
}: UpdateWorkflowOptions = {}) {
  const { $api } = useNuxtApp();
  const { t } = useI18n();
  const workspaceId = useActiveWorkspaceId();
  const queryClient = useQueryClient();
  return useMutation<WorkflowResponse, unknown, UpdateWorkflowVariables>({
    mutationFn: ({ workflowId, ...body }) =>
      $api<WorkflowResponse>(
        `/workspace/${toValue(workspaceId)}/workflow/${workflowId}`,
        {
          method: 'PATCH',
          body,
        },
      ),
    onSuccess: (response) => {
      queryClient.invalidateQueries({
        queryKey: workflowKeys.all(workspaceId),
      });
      queryClient.invalidateQueries({
        queryKey: workflowKeys.detail(workspaceId, response.workflow.id),
      });
      if (showSuccessToast) {
        toast.success(t('workflow.toast.saved'));
      }
    },
    onError: (error) => {
      toast.error(toErrorMessage(error, t('workflow.toast.saveFailed')));
    },
  });
}

interface AutosaveWorkflowVariables extends UpdateWorkflowRequest {
  workspaceId: string;
  workflowId: string;
}

/** The active workspace at the moment a save starts. Throws so the save fails instead of hitting a wrong URL. */
export function requireActiveWorkspaceId(
  workspaceId: MaybeRefOrGetter<string | null | undefined>,
): string {
  const id = toValue(workspaceId);
  if (!id) {
    throw new Error('No active workspace');
  }
  return id;
}

/**
 * Update for the autosaves. The workspace comes in the variables so a retry
 * after a workspace switch still hits the workflow's own workspace.
 * Failures are retried and reported by `useAutosave`, not toasted here.
 */
export function useAutosaveWorkflow(workflowId: MaybeRefOrGetter<string>) {
  const { $api } = useNuxtApp();
  const queryClient = useQueryClient();
  return useMutation<WorkflowResponse, unknown, AutosaveWorkflowVariables>({
    ...autosaveMutationOptions(
      'workflow',
      computed(() => toValue(workflowId)),
      ({ workspaceId, workflowId }: AutosaveWorkflowVariables) =>
        workflowKeys.detail(workspaceId, workflowId),
    ),
    mutationFn: ({ workspaceId, workflowId: savedWorkflowId, ...body }) =>
      $api<WorkflowResponse>(
        `/workspace/${workspaceId}/workflow/${savedWorkflowId}`,
        {
          method: 'PATCH',
          body,
        },
      ),
    onSuccess: (response, { workspaceId }) => {
      queryClient.setQueryData(
        workflowKeys.detail(workspaceId, response.workflow.id),
        response,
      );
      queryClient.invalidateQueries({
        queryKey: [...workflowKeys.all(workspaceId), 'list'],
      });
    },
  });
}

export function useDeleteWorkflow() {
  const { $api } = useNuxtApp();
  const { t } = useI18n();
  const workspaceId = useActiveWorkspaceId();
  const queryClient = useQueryClient();
  return useMutation<void, unknown, string>({
    mutationFn: (workflowId) =>
      $api<void>(`/workspace/${toValue(workspaceId)}/workflow/${workflowId}`, {
        method: 'DELETE',
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: workflowKeys.all(workspaceId),
      });
      toast.success(t('workflow.toast.deleted'));
    },
    onError: () => {
      toast.error(t('workflow.toast.deleteFailed'));
    },
  });
}

export function usePublishWorkflow() {
  const { $api } = useNuxtApp();
  const { t } = useI18n();
  const workspaceId = useActiveWorkspaceId();
  const queryClient = useQueryClient();
  return useMutation<WorkflowResponse, unknown, string>({
    mutationFn: (workflowId) =>
      $api<WorkflowResponse>(
        `/workspace/${toValue(workspaceId)}/workflow/${workflowId}/publish`,
        {
          method: 'POST',
        },
      ),
    onSuccess: (response) => {
      queryClient.invalidateQueries({
        queryKey: workflowKeys.detail(workspaceId, response.workflow.id),
      });
      toast.success(t('workflow.toast.published'));
    },
    onError: (error) => {
      toast.error(toErrorMessage(error, t('workflow.toast.publishFailed')));
    },
  });
}

export function useCreateWorkflowRun(workflowId: MaybeRefOrGetter<string>) {
  const { $api } = useNuxtApp();
  const { t } = useI18n();
  const workspaceId = useActiveWorkspaceId();
  const queryClient = useQueryClient();
  return useMutation<WorkflowRunResponse, unknown, string | undefined>({
    mutationFn: (input) =>
      $api<WorkflowRunResponse>(
        `/workspace/${toValue(workspaceId)}/workflow/${toValue(workflowId)}/run`,
        {
          method: 'POST',
          body: { input },
        },
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: workflowKeys.runs(workspaceId, workflowId),
      });
    },
    onError: (error) => {
      toast.error(toErrorMessage(error, t('workflow.toast.runStartFailed')));
    },
  });
}

export function useCancelWorkflowRun(
  workflowId: MaybeRefOrGetter<string>,
  runId: MaybeRefOrGetter<string>,
) {
  const { $api } = useNuxtApp();
  const { t } = useI18n();
  const workspaceId = useActiveWorkspaceId();
  const queryClient = useQueryClient();
  return useMutation<WorkflowRunResponse, unknown, void>({
    mutationFn: () =>
      $api<WorkflowRunResponse>(
        `/workspace/${toValue(workspaceId)}/workflow/${toValue(workflowId)}/run/${toValue(runId)}/cancel`,
        { method: 'POST' },
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: workflowKeys.run(workspaceId, workflowId, runId),
      });
      queryClient.invalidateQueries({
        queryKey: workflowKeys.runs(workspaceId, workflowId),
      });
      toast.success(t('workflow.toast.runCancelled'));
    },
    onError: (error) => {
      toast.error(toErrorMessage(error, t('workflow.toast.runCancelFailed')));
    },
  });
}

export function useGetWorkflowRuns(
  workflowId: MaybeRefOrGetter<string>,
  options: QueryOptionOverrides<WorkflowRunManyResponse> = {},
) {
  const { $api } = useNuxtApp();
  const workspaceId = useActiveWorkspaceId();
  return useQuery<WorkflowRunManyResponse>({
    queryKey: workflowKeys.runs(workspaceId, workflowId),
    queryFn: ({ signal }) =>
      $api<WorkflowRunManyResponse>(
        `/workspace/${toValue(workspaceId)}/workflow/${toValue(workflowId)}/run`,
        {
          method: 'GET',
          signal,
        },
      ),
    enabled: () => !!toValue(workspaceId) && !!toValue(workflowId),
    ...options,
  });
}

export function useGetWorkflowRun(
  workflowId: MaybeRefOrGetter<string>,
  runId: MaybeRefOrGetter<string>,
  options: QueryOptionOverrides<WorkflowRunResponse> = {},
) {
  const { $api } = useNuxtApp();
  const workspaceId = useActiveWorkspaceId();
  return useQuery<WorkflowRunResponse>({
    queryKey: workflowKeys.run(workspaceId, workflowId, runId),
    queryFn: ({ signal }) =>
      $api<WorkflowRunResponse>(
        `/workspace/${toValue(workspaceId)}/workflow/${toValue(workflowId)}/run/${toValue(runId)}`,
        { method: 'GET', signal },
      ),
    enabled: () =>
      !!toValue(workspaceId) && !!toValue(workflowId) && !!toValue(runId),
    ...options,
  });
}
