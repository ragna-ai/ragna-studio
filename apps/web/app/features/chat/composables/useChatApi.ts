import type { QueryOptionOverrides } from '~/lib/query-options';
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query';
import type { UIMessage } from 'ai';
import { toast } from '~/lib/toast';
import type { AgentMarkFields } from '~/features/agent/types';
import type { ChatAgent } from '~/features/chat/types';
import { toErrorMessage } from '~/lib/api-error';

type WorkspaceId = MaybeRefOrGetter<string | null | undefined>;

export const chatKeys = {
  all: (workspaceId: WorkspaceId) => ['chats', workspaceId] as const,
  list: (
    workspaceId: WorkspaceId,
    page: MaybeRefOrGetter<number>,
    limit: MaybeRefOrGetter<number>,
  ) => ['chats', workspaceId, 'list', page, limit] as const,
  detail: (workspaceId: WorkspaceId, chatId: MaybeRefOrGetter<string>) =>
    ['chats', workspaceId, 'detail', chatId] as const,
  history: (workspaceId: WorkspaceId) =>
    ['chats', workspaceId, 'history'] as const,
  recent: (workspaceId: WorkspaceId) =>
    ['chats', workspaceId, 'recent'] as const,
  search: (
    workspaceId: WorkspaceId,
    query: MaybeRefOrGetter<string>,
    page: MaybeRefOrGetter<number>,
    limit: MaybeRefOrGetter<number>,
    snippetsPerChat: MaybeRefOrGetter<number>,
    caseSensitive: MaybeRefOrGetter<boolean>,
  ) =>
    [
      'chats',
      workspaceId,
      'search',
      query,
      page,
      limit,
      snippetsPerChat,
      caseSensitive,
    ] as const,
};

export interface ChatResponse {
  chat: {
    id: string;
    agent: ChatAgent;
    title: string;
    messages?: UIMessage[] | null;
    createdAt: string;
    updatedAt: string;
  };
}

/** What POST /chat returns: the stored row, without the agent relation. */
export interface CreatedChat {
  id: string;
  title: string;
  agentId: string;
}

export interface CreateChatResponse {
  chat: CreatedChat;
}

interface NewChatBody {
  agentId: string;
}

export interface ChatHistoryItem {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  lastMessageAt: string;
  agent: AgentMarkFields & {
    id: string;
    name: string;
    aiModel: {
      id: string;
      provider: string;
      displayName: string;
    };
  };
  forkedFrom: { chatId: string; title: string } | null;
}

export interface ChatHistoryResponse {
  chats: ChatHistoryItem[];
  meta: { totalCount: number };
}

export function useGetChat(
  chatId: MaybeRefOrGetter<string>,
  options: QueryOptionOverrides<ChatResponse> = {},
) {
  const { $api } = useNuxtApp();
  const workspaceId = useActiveWorkspaceId();
  return useQuery<ChatResponse>({
    queryKey: chatKeys.detail(workspaceId, chatId),
    queryFn: ({ signal }) =>
      $api<ChatResponse>(
        `/workspace/${toValue(workspaceId)}/chat/${toValue(chatId)}`,
        {
          method: 'GET',
          signal,
        },
      ),
    enabled: () => !!toValue(workspaceId) && !!toValue(chatId),
    // Messages change outside vue-query via the AI SDK stream, and the
    // consumer renders the first snapshot only, so never serve cached data.
    staleTime: 0,
    gcTime: 0,
    // Collapse an empty message list to null at the boundary.
    select: (data: ChatResponse) => ({
      ...data,
      chat: {
        ...data.chat,
        messages: data.chat.messages?.length ? data.chat.messages : undefined,
      },
    }),
    ...options,
  });
}

export function useGetChatHistory(
  options: QueryOptionOverrides<ChatHistoryResponse> = {},
) {
  const { $api } = useNuxtApp();
  const workspaceId = useActiveWorkspaceId();
  return useQuery<ChatHistoryResponse>({
    queryKey: chatKeys.history(workspaceId),
    queryFn: ({ signal }) =>
      $api<ChatHistoryResponse>(`/workspace/${toValue(workspaceId)}/chat`, {
        method: 'GET',
        query: { page: 1, limit: 60 },
        signal,
      }),
    enabled: () => !!toValue(workspaceId),
    placeholderData: (prev: ChatHistoryResponse | undefined) => prev, // keep previous results while refetching
    ...options,
  });
}

export function useGetRecentChats(
  options: QueryOptionOverrides<ChatHistoryResponse> = {},
) {
  const { $api } = useNuxtApp();
  const workspaceId = useActiveWorkspaceId();
  return useQuery<ChatHistoryResponse>({
    queryKey: chatKeys.recent(workspaceId),
    queryFn: ({ signal }) =>
      $api<ChatHistoryResponse>(`/workspace/${toValue(workspaceId)}/chat`, {
        method: 'GET',
        query: { page: 1, limit: 5 },
        signal,
      }),
    enabled: () => !!toValue(workspaceId),
    ...options,
  });
}

export function useCreateChat() {
  const { $api } = useNuxtApp();
  const { t } = useI18n();
  const workspaceId = useActiveWorkspaceId();
  const queryClient = useQueryClient();
  return useMutation<CreateChatResponse, unknown, NewChatBody>({
    mutationFn: (body) =>
      $api<CreateChatResponse>(`/workspace/${toValue(workspaceId)}/chat`, {
        method: 'POST',
        body,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: chatKeys.all(workspaceId) });
    },
    onError: (error) => {
      toast.error(toErrorMessage(error, t('chat.toast.createFailed')));
    },
  });
}

export function useCreateChatAndNavigate() {
  const { mutateAsync: createChat, ...rest } = useCreateChat();

  const createChatAndNavigate = async (agentId: string) => {
    if (!agentId) throw new Error('Cannot create new chat without agentId');
    const { chat } = await createChat({ agentId });
    if (!chat || !chat.id) throw new Error('Chat object empty');
    await navigateTo(`/chat/${chat.id}`);
  };

  return { createChatAndNavigate, ...rest };
}

interface BranchChatVariables {
  chatId: string;
  messageId: string;
}

/**
 * "Branch from here": copies chatId's messages up
 * to and including messageId into a brand new chat and navigates to it,
 * mirroring useCreateChatAndNavigate.
 */
export function useBranchChatAndNavigate() {
  const { $api } = useNuxtApp();
  const { t } = useI18n();
  const workspaceId = useActiveWorkspaceId();
  const queryClient = useQueryClient();

  const mutation = useMutation<ChatResponse, unknown, BranchChatVariables>({
    mutationFn: ({ chatId, messageId }) =>
      $api<ChatResponse>(
        `/workspace/${toValue(workspaceId)}/chat/${chatId}/branch`,
        {
          method: 'POST',
          body: { messageId },
        },
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: chatKeys.all(workspaceId) });
    },
    onError: (error) => {
      toast.error(toErrorMessage(error, t('chat.toast.branchFailed')));
    },
  });

  const branchChatAndNavigate = async (variables: BranchChatVariables) => {
    const { chat } = await mutation.mutateAsync(variables);
    await navigateTo(`/chat/${chat.id}`);
  };

  return { branchChatAndNavigate, ...mutation };
}

interface UpdateChatTitleVariables {
  chatId: string;
  title: string;
}

export function useUpdateChatTitle() {
  const { $api } = useNuxtApp();
  const { t } = useI18n();
  const workspaceId = useActiveWorkspaceId();
  const queryClient = useQueryClient();
  return useMutation<ChatResponse, unknown, UpdateChatTitleVariables>({
    mutationFn: ({ chatId, title }) =>
      $api<ChatResponse>(`/workspace/${toValue(workspaceId)}/chat/${chatId}`, {
        method: 'PATCH',
        body: { title },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: chatKeys.all(workspaceId) });
    },
    onError: (error) => {
      toast.error(toErrorMessage(error, t('chat.toast.renameFailed')));
    },
  });
}

export function useDeleteChat() {
  const { $api } = useNuxtApp();
  const { t } = useI18n();
  const workspaceId = useActiveWorkspaceId();
  const queryClient = useQueryClient();
  return useMutation<void, unknown, string>({
    mutationFn: (chatId: string) =>
      $api<void>(`/workspace/${toValue(workspaceId)}/chat/${chatId}`, {
        method: 'DELETE',
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: chatKeys.all(workspaceId) });
      toast.success(t('chat.toast.deleted'));
    },
    onError: (error) => {
      toast.error(toErrorMessage(error, t('chat.toast.deleteFailed')));
    },
  });
}

function attachmentsBasePath(
  workspaceId: WorkspaceId,
  chatId: MaybeRefOrGetter<string>,
) {
  return `/workspace/${toValue(workspaceId)}/chat/${toValue(chatId)}/attachments`;
}

/**
 * One uploaded file, as returned by the attachments endpoint.
 * `url` is a public CDN url for
 * images and an authenticated API download path for documents.
 */
export interface ChatAttachment {
  id: string;
  mediaId: string;
  filename: string;
  mediaType: string;
  size: number;
  url: string;
}

export interface UploadChatAttachmentsResponse {
  attachments: ChatAttachment[];
}

export interface UploadChatAttachmentsVariables {
  chatId: string;
  files: File[];
}

/**
 * Error handling is left to the caller (~/features/chat/composables/useChatAttachments.ts):
 * it renders a per-item retry/dismiss state instead of a toast, so a
 * generic `onError` here would double-report the same failure.
 */
export function useUploadChatAttachments() {
  const { $api } = useNuxtApp();
  const workspaceId = useActiveWorkspaceId();
  return useMutation<
    UploadChatAttachmentsResponse,
    unknown,
    UploadChatAttachmentsVariables
  >({
    mutationFn: ({ chatId, files }) => {
      const formData = new FormData();
      files.forEach((file) => formData.append('files', file));
      return $api<UploadChatAttachmentsResponse>(
        attachmentsBasePath(workspaceId, chatId),
        {
          method: 'POST',
          body: formData,
        },
      );
    },
  });
}

export interface DeleteChatAttachmentVariables {
  chatId: string;
  attachmentId: string;
}

/**
 * Also left to the caller to report, for the same reason as the upload
 * mutation above.
 */
export function useDeleteChatAttachment() {
  const { $api } = useNuxtApp();
  const workspaceId = useActiveWorkspaceId();
  return useMutation<void, unknown, DeleteChatAttachmentVariables>({
    mutationFn: ({ chatId, attachmentId }) =>
      $api<void>(
        `${attachmentsBasePath(workspaceId, chatId)}/${attachmentId}`,
        {
          method: 'DELETE',
        },
      ),
  });
}
