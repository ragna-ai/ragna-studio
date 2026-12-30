import type { QueryOptionOverrides } from '~/lib/query-options';
import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/vue-query';
import { toast } from '~/lib/toast';
import type {
  CreateTaskRequest,
  MoveTaskRequest,
  TaskDetailResponse,
  TaskListResponse,
  TaskPriority,
  TaskResponse,
  TaskStatus,
  UpdateTaskRequest,
} from '~/features/task/types';
import { autosaveMutationOptions } from '~/composables/autosave/autosave-queue';
import { toErrorMessage } from '~/lib/api-error';

type WorkspaceId = MaybeRefOrGetter<string | null | undefined>;

export interface TaskListFilterRefs {
  status?: MaybeRefOrGetter<TaskStatus | null | undefined>;
  priority?: MaybeRefOrGetter<TaskPriority | null | undefined>;
  taskLabelId?: MaybeRefOrGetter<string | null | undefined>;
}

export const taskKeys = {
  all: (workspaceId: WorkspaceId) => ['tasks', workspaceId] as const,
  list: (workspaceId: WorkspaceId, filters: TaskListFilterRefs) =>
    [
      'tasks',
      workspaceId,
      'list',
      filters.status,
      filters.priority,
      filters.taskLabelId,
    ] as const,
  detail: (workspaceId: WorkspaceId, taskId: MaybeRefOrGetter<string>) =>
    ['tasks', workspaceId, 'detail', taskId] as const,
  attachments: (workspaceId: WorkspaceId, taskId: MaybeRefOrGetter<string>) =>
    ['tasks', workspaceId, 'detail', taskId, 'attachments'] as const,
};

function taskBasePath(workspaceId: WorkspaceId): string {
  return `/workspace/${toValue(workspaceId)}/task`;
}

/** A predicate, since the `all` key prefix would also match detail queries. */
export function invalidateTaskLists(
  queryClient: QueryClient,
  workspaceId: WorkspaceId,
): Promise<void> {
  const resolvedWorkspaceId = toValue(workspaceId);
  return queryClient.invalidateQueries({
    predicate: (query) =>
      query.queryKey[0] === 'tasks' &&
      query.queryKey[1] === resolvedWorkspaceId &&
      query.queryKey[2] === 'list',
  });
}

/** Not paginated: a board needs every card. */
export function useGetTasks(
  filters: TaskListFilterRefs = {},
  options: QueryOptionOverrides<TaskListResponse> = {},
) {
  const { $api } = useNuxtApp();
  const workspaceId = useActiveWorkspaceId();
  return useQuery<TaskListResponse>({
    queryKey: taskKeys.list(workspaceId, filters),
    queryFn: ({ signal }) =>
      $api<TaskListResponse>(taskBasePath(workspaceId), {
        method: 'GET',
        query: {
          status: toValue(filters.status) || undefined,
          priority: toValue(filters.priority) || undefined,
          taskLabelId: toValue(filters.taskLabelId) || undefined,
        },
        signal,
      }),
    enabled: () => !!toValue(workspaceId),
    ...options,
  });
}

export function useGetTask(
  taskId: MaybeRefOrGetter<string>,
  options: QueryOptionOverrides<TaskDetailResponse> = {},
) {
  const { $api } = useNuxtApp();
  const workspaceId = useActiveWorkspaceId();
  return useQuery<TaskDetailResponse>({
    queryKey: taskKeys.detail(workspaceId, taskId),
    queryFn: ({ signal }) =>
      $api<TaskDetailResponse>(
        `${taskBasePath(workspaceId)}/${toValue(taskId)}`,
        {
          method: 'GET',
          signal,
        },
      ),
    enabled: () => !!toValue(workspaceId) && !!toValue(taskId),
    // Newer text shows up when the user returns to the tab.
    refetchOnWindowFocus: 'always',
    ...options,
  });
}

export function useCreateTask() {
  const { $api } = useNuxtApp();
  const { t } = useI18n();
  const workspaceId = useActiveWorkspaceId();
  const queryClient = useQueryClient();
  return useMutation<TaskResponse, unknown, CreateTaskRequest>({
    mutationFn: (body) =>
      $api<TaskResponse>(taskBasePath(workspaceId), { method: 'POST', body }),
    onSuccess: (_response, { parentTaskId }) => {
      if (parentTaskId) {
        queryClient.invalidateQueries({
          queryKey: taskKeys.detail(workspaceId, parentTaskId),
        });
      }
      return invalidateTaskLists(queryClient, workspaceId);
    },
    onError: (error) => {
      toast.error(toErrorMessage(error, t('task.toast.createFailed')));
    },
  });
}

interface UpdateTaskVariables extends UpdateTaskRequest {
  taskId: string;
}

/** PATCH returns a bare row, so patch the detail cache. Only label or agent changes refetch it, once. */
export function useUpdateTask() {
  const { $api } = useNuxtApp();
  const { t } = useI18n();
  const workspaceId = useActiveWorkspaceId();
  const queryClient = useQueryClient();
  return useMutation<TaskResponse, unknown, UpdateTaskVariables>({
    mutationFn: ({ taskId, ...body }) =>
      $api<TaskResponse>(`${taskBasePath(workspaceId)}/${taskId}`, {
        method: 'PATCH',
        body,
      }),
    onSuccess: (response, { taskId, labelIds, assignedAgentId }) => {
      queryClient.setQueryData<TaskDetailResponse>(
        taskKeys.detail(workspaceId, taskId),
        (previous) =>
          previous
            ? { task: { ...previous.task, ...response.task } }
            : previous,
      );

      const touchesJoinedFields =
        labelIds !== undefined || assignedAgentId !== undefined;
      if (touchesJoinedFields) {
        queryClient.invalidateQueries({
          queryKey: taskKeys.detail(workspaceId, taskId),
        });
      }

      return invalidateTaskLists(queryClient, workspaceId);
    },
    onError: (error) => {
      toast.error(toErrorMessage(error, t('task.toast.saveFailed')));
    },
  });
}

type AutosaveTaskVariables = {
  /** Fixed when the save is queued. */
  workspaceId: string;
  taskId: string;
} & (
  | { title: string; expectedTitleVersion?: number }
  | { description: string; expectedDescriptionVersion?: number }
);

type VersionedTaskText =
  | { title: string; titleVersion: number | undefined }
  | { description: string; descriptionVersion: number | undefined };

export function useCacheTaskText() {
  const queryClient = useQueryClient();
  return (workspaceId: string, taskId: string, text: VersionedTaskText) =>
    queryClient.setQueryData<TaskDetailResponse>(
      taskKeys.detail(workspaceId, taskId),
      (previous) =>
        previous ? { task: { ...previous.task, ...text } } : previous,
    );
}

/** Writes the sent text to the cache and refetches no detail. `useAutosave` reports failures. */
export function useAutosaveTask(taskId: MaybeRef<string>) {
  const { $api } = useNuxtApp();
  const queryClient = useQueryClient();
  const cacheText = useCacheTaskText();
  return useMutation<TaskResponse, unknown, AutosaveTaskVariables>({
    ...autosaveMutationOptions(
      'task',
      taskId,
      ({ workspaceId, taskId }: AutosaveTaskVariables) =>
        taskKeys.detail(workspaceId, taskId),
      (variables) => {
        const edit =
          'title' in variables
            ? { title: variables.title }
            : { description: variables.description };
        queryClient.setQueryData<TaskDetailResponse>(
          taskKeys.detail(variables.workspaceId, variables.taskId),
          (previous) =>
            previous ? { task: { ...previous.task, ...edit } } : previous,
        );
      },
    ),
    mutationFn: ({ workspaceId, taskId, ...body }) =>
      $api<TaskResponse>(`${taskBasePath(workspaceId)}/${taskId}`, {
        method: 'PATCH',
        body,
      }),
    onSuccess: async ({ task }, variables) => {
      const { workspaceId, taskId } = variables;
      // A read still under way may hold the text from before this save.
      await queryClient.cancelQueries({
        queryKey: taskKeys.detail(workspaceId, taskId),
        exact: true,
      });
      const { title, titleVersion, description, descriptionVersion } = task;
      cacheText(
        workspaceId,
        taskId,
        'title' in variables
          ? { title, titleVersion }
          : { description, descriptionVersion },
      );
      if ('title' in variables) {
        await invalidateTaskLists(queryClient, workspaceId);
      }
    },
  });
}

/** Makes the next visit read the server, not unsaved text in the cache. */
export function useRemoveCachedTask() {
  const queryClient = useQueryClient();
  return (workspaceId: string, taskId: string) =>
    queryClient.removeQueries({
      queryKey: taskKeys.detail(workspaceId, taskId),
      exact: true,
    });
}

interface MoveTaskVariables extends MoveTaskRequest {
  taskId: string;
}

/** No optimistic patch: the board moves the card itself and rolls back via `onError`. */
export function useMoveTask() {
  const { $api } = useNuxtApp();
  const { t } = useI18n();
  const workspaceId = useActiveWorkspaceId();
  const queryClient = useQueryClient();
  return useMutation<TaskResponse, unknown, MoveTaskVariables>({
    mutationFn: ({ taskId, ...body }) =>
      $api<TaskResponse>(`${taskBasePath(workspaceId)}/${taskId}/move`, {
        method: 'POST',
        body,
      }),
    onSuccess: (response, { taskId }) => {
      // Move only changes status and sortOrder, so patch the detail cache instead of refetching.
      queryClient.setQueryData<TaskDetailResponse>(
        taskKeys.detail(workspaceId, taskId),
        (previous) =>
          previous
            ? { task: { ...previous.task, ...response.task } }
            : previous,
      );
    },
    onError: (error) => {
      toast.error(toErrorMessage(error, t('task.toast.moveFailed')));
    },
    onSettled: () =>
      // Returned so it stays pending until the refetch, or a fast second drag reads stale `props.tasks`.
      invalidateTaskLists(queryClient, workspaceId),
  });
}

export function useDeleteTask() {
  const { $api } = useNuxtApp();
  const { t } = useI18n();
  const workspaceId = useActiveWorkspaceId();
  const queryClient = useQueryClient();
  return useMutation<void, unknown, string>({
    mutationFn: (taskId) =>
      $api<void>(`${taskBasePath(workspaceId)}/${taskId}`, {
        method: 'DELETE',
      }),
    onSuccess: async () => {
      await invalidateTaskLists(queryClient, workspaceId);
      toast.success(t('task.toast.deleted'));
    },
    onError: (error) => {
      toast.error(toErrorMessage(error, t('task.toast.deleteFailed')));
    },
  });
}

function taskAttachmentsBasePath(
  workspaceId: WorkspaceId,
  taskId: MaybeRefOrGetter<string>,
): string {
  return `${taskBasePath(workspaceId)}/${toValue(taskId)}/attachments`;
}

/** `url` is a public CDN url for images, an authenticated API path for documents. */
export interface TaskAttachment {
  id: string;
  mediaId: string;
  filename: string;
  mediaType: string;
  size: number;
  url: string;
}

export interface GetTaskAttachmentsResponse {
  attachments: TaskAttachment[];
}

export function useGetTaskAttachments(
  taskId: MaybeRefOrGetter<string>,
  options: QueryOptionOverrides<GetTaskAttachmentsResponse> = {},
) {
  const { $api } = useNuxtApp();
  const workspaceId = useActiveWorkspaceId();
  return useQuery<GetTaskAttachmentsResponse>({
    queryKey: taskKeys.attachments(workspaceId, taskId),
    queryFn: ({ signal }) =>
      $api<GetTaskAttachmentsResponse>(
        taskAttachmentsBasePath(workspaceId, taskId),
        {
          method: 'GET',
          signal,
        },
      ),
    enabled: () => !!toValue(workspaceId) && !!toValue(taskId),
    ...options,
  });
}

export interface UploadTaskAttachmentsResponse {
  attachments: TaskAttachment[];
}

export interface UploadTaskAttachmentsVariables {
  taskId: string;
  files: File[];
}

/** No `onError`: the caller renders per-item failure state. */
export function useUploadTaskAttachments() {
  const { $api } = useNuxtApp();
  const workspaceId = useActiveWorkspaceId();
  const queryClient = useQueryClient();
  return useMutation<
    UploadTaskAttachmentsResponse,
    unknown,
    UploadTaskAttachmentsVariables
  >({
    mutationFn: ({ taskId, files }) => {
      const formData = new FormData();
      files.forEach((file) => formData.append('files', file));
      return $api<UploadTaskAttachmentsResponse>(
        taskAttachmentsBasePath(workspaceId, taskId),
        {
          method: 'POST',
          body: formData,
        },
      );
    },
    onSuccess: (_response, { taskId }) => {
      queryClient.invalidateQueries({
        queryKey: taskKeys.attachments(workspaceId, taskId),
      });
    },
  });
}

export interface DeleteTaskAttachmentVariables {
  taskId: string;
  attachmentId: string;
}

/** The caller reports errors. */
export function useDeleteTaskAttachment() {
  const { $api } = useNuxtApp();
  const workspaceId = useActiveWorkspaceId();
  const queryClient = useQueryClient();
  return useMutation<void, unknown, DeleteTaskAttachmentVariables>({
    mutationFn: ({ taskId, attachmentId }) =>
      $api<void>(
        `${taskAttachmentsBasePath(workspaceId, taskId)}/${attachmentId}`,
        {
          method: 'DELETE',
        },
      ),
    onSuccess: (_response, { taskId }) => {
      queryClient.invalidateQueries({
        queryKey: taskKeys.attachments(workspaceId, taskId),
      });
    },
  });
}
