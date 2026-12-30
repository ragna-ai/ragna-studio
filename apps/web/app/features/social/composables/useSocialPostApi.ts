import {
  useMutation,
  useMutationState,
  useQuery,
  useQueryClient,
} from '@tanstack/vue-query';
import type { UseQueryOptions } from '@tanstack/vue-query';
import { toast } from '~/lib/toast';
import { toErrorMessage } from '~/lib/api-error';
import type { ApiFetch } from '~/lib/api-fetch';
import type { StatusTone } from '~/components/status/Status.vue';

type WorkspaceId = MaybeRefOrGetter<string>;

function postsBasePath(workspaceId: WorkspaceId): string {
  return `/workspace/${toValue(workspaceId)}/social-post`;
}

export const socialPostKeys = {
  all: (workspaceId: WorkspaceId) => ['social-posts', workspaceId] as const,
  list: (
    workspaceId: WorkspaceId,
    page: MaybeRefOrGetter<number>,
    limit: MaybeRefOrGetter<number>,
  ) => ['social-posts', workspaceId, 'list', page, limit] as const,
  detail: (workspaceId: WorkspaceId, postId: MaybeRefOrGetter<string>) =>
    ['social-posts', workspaceId, 'detail', postId] as const,
  mediaUpload: () => ['social-posts', 'media', 'upload'] as const,
};

export type SocialPostStatus = 'draft' | 'publishing' | 'published' | 'failed';

export const SOCIAL_POST_STATUS_TONE: Record<SocialPostStatus, StatusTone> = {
  draft: 'neutral',
  publishing: 'pending',
  published: 'ok',
  failed: 'danger',
};

/**
 * Client-side mirror of the API's limits (apps/api/src/services/social-post.service.ts),
 * so invalid attachments are rejected before a request is even sent.
 */
export const SOCIAL_POST_MAX_CONTENT_LENGTH = 3000;
export const SOCIAL_POST_MAX_MEDIA = 9;
export const SOCIAL_POST_MAX_MEDIA_BYTES = 10 * 1024 * 1024; // 10 MB
export const SOCIAL_POST_ALLOWED_MEDIA_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/gif',
] as const;

export interface SocialPostMedia {
  id: string;
  storageKey: string;
  mimeType: string;
  altText: string | null;
  sortOrder: number;
  imageUrl: string;
}

export interface SocialPost {
  id: string;
  platform: string;
  content: string;
  /** Missing from an API older than this build. */
  contentVersion?: number;
  status: SocialPostStatus;
  source: string;
  externalId: string | null;
  externalUrl: string | null;
  publishedAt: string | null;
  publishError: string | null;
  createdAt: string;
  updatedAt: string;
  media: SocialPostMedia[];
  connection: SocialPostConnection | null;
}

export interface SocialPostConnection {
  id: string;
  externalEmail: string | null;
  displayName: string | null;
}

export interface SocialPostManyResponse {
  posts: SocialPost[];
  meta: {
    totalCount: number;
  };
}

export interface SocialPostResponse {
  post: SocialPost;
}

export interface SocialPostMediaResponse {
  media: SocialPostMedia;
}

function socialPostDetailQueryOptions(
  api: ApiFetch,
  workspaceId: WorkspaceId,
  postId: MaybeRefOrGetter<string>,
): UseQueryOptions<SocialPostResponse> {
  return {
    queryKey: socialPostKeys.detail(workspaceId, postId),
    queryFn: ({ signal }) =>
      api<SocialPostResponse>(
        `${postsBasePath(workspaceId)}/${toValue(postId)}`,
        {
          method: 'GET',
          signal,
        },
      ),
  };
}

/** Returns a function that warms the cache with a post's detail. */
export function usePrefetchSocialPost() {
  const { $api } = useNuxtApp();
  const workspaceId = useActiveWorkspaceId();
  const prefetchRecord = usePrefetchRecord();
  return (postId: string) => {
    if (!workspaceId.value) return;
    prefetchRecord(
      postId,
      socialPostDetailQueryOptions($api, workspaceId, postId),
    );
  };
}

/**
 * A single post, fetched from its own detail endpoint. Its query key sits
 * under the same `social-posts` root as the list query (see
 * `socialPostKeys`), so mutations that invalidate `socialPostKeys.all`
 * refresh both together.
 */
export function useGetSocialPost(postId: MaybeRefOrGetter<string>) {
  const { $api } = useNuxtApp();
  const workspaceId = useActiveWorkspaceId();
  const { data, isLoading, isError } = useQuery<SocialPostResponse>({
    ...socialPostDetailQueryOptions($api, workspaceId, postId),
    enabled: () => !!toValue(workspaceId) && !!toValue(postId),
    // Newer text shows up when the user returns to the tab.
    refetchOnWindowFocus: 'always',
  });

  const post = computed(() => data.value?.post ?? null);

  return { post, isLoading, isError };
}

export function useCreateSocialPost() {
  const { $api } = useNuxtApp();
  const workspaceId = useActiveWorkspaceId();
  const queryClient = useQueryClient();
  const { t } = useI18n();

  return useMutation<SocialPostResponse, unknown, string>({
    mutationFn: (content) =>
      $api<SocialPostResponse>(postsBasePath(workspaceId), {
        method: 'POST',
        body: { content },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: socialPostKeys.all(workspaceId),
      });
    },
    onError: (error) =>
      toast.error(toErrorMessage(error, t('social.toast.createError'))),
  });
}

interface UpdateSocialPostVariables {
  /** The post's workspace, not the one active when the request starts. */
  workspaceId: string;
  id: string;
  content: string;
  expectedContentVersion?: number;
}

export function useUpdateSocialPost() {
  const { $api } = useNuxtApp();
  const queryClient = useQueryClient();

  return useMutation<SocialPostResponse, unknown, UpdateSocialPostVariables>({
    mutationFn: ({ workspaceId, id, content, expectedContentVersion }) =>
      $api<SocialPostResponse>(`${postsBasePath(workspaceId)}/${id}`, {
        method: 'PATCH',
        body: { content, expectedContentVersion },
      }),
    onSuccess: (response, { workspaceId, id }) => {
      // Before the refetch lands, a reopened post must not start from the old version.
      queryClient.setQueryData(
        socialPostKeys.detail(workspaceId, id),
        response,
      );
      queryClient.invalidateQueries({
        queryKey: socialPostKeys.all(workspaceId),
      });
    },
  });
}

/**
 * Writes the stored text into the detail cache after the user loaded it, and reads the rest of
 * the post again: its status may have changed too.
 */
export function useCacheSocialPostContent() {
  const queryClient = useQueryClient();
  return (
    workspaceId: string,
    postId: string,
    content: string,
    contentVersion: number,
  ) => {
    queryClient.setQueryData<SocialPostResponse>(
      socialPostKeys.detail(workspaceId, postId),
      (previous) =>
        previous
          ? { post: { ...previous.post, content, contentVersion } }
          : previous,
    );
    queryClient.invalidateQueries({
      queryKey: socialPostKeys.all(workspaceId),
    });
  };
}

export function useDeleteSocialPost() {
  const { $api } = useNuxtApp();
  const workspaceId = useActiveWorkspaceId();
  const queryClient = useQueryClient();
  const { t } = useI18n();

  return useMutation<void, unknown, string>({
    mutationFn: (id) =>
      $api<void>(`${postsBasePath(workspaceId)}/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: socialPostKeys.all(workspaceId),
      });
      toast.success(t('social.toast.deleteSuccess'));
    },
    onError: (error) =>
      toast.error(toErrorMessage(error, t('social.toast.deleteError'))),
  });
}

export function usePublishSocialPost() {
  const { $api } = useNuxtApp();
  const workspaceId = useActiveWorkspaceId();
  const queryClient = useQueryClient();
  const { t } = useI18n();

  return useMutation<SocialPostResponse, unknown, string>({
    mutationFn: (id) =>
      $api<SocialPostResponse>(`${postsBasePath(workspaceId)}/${id}/publish`, {
        method: 'POST',
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: socialPostKeys.all(workspaceId),
      });
      toast.success(t('social.toast.publishSuccess'));
    },
    onError: (error) => {
      // Invalidate too: a failed publish still updates the post's status
      // and publishError server-side.
      queryClient.invalidateQueries({
        queryKey: socialPostKeys.all(workspaceId),
      });

      toast.error(toErrorMessage(error, t('social.toast.publishError')));
    },
  });
}

export interface UploadSocialPostMediaVariables {
  postId: string;
  file: File;
}

export function useUploadSocialPostMedia() {
  const { $api } = useNuxtApp();
  const workspaceId = useActiveWorkspaceId();
  const queryClient = useQueryClient();
  const { t } = useI18n();

  return useMutation<
    SocialPostMediaResponse,
    unknown,
    UploadSocialPostMediaVariables
  >({
    mutationKey: socialPostKeys.mediaUpload(),
    mutationFn: ({ postId, file }) => {
      const formData = new FormData();
      formData.append('file', file);
      return $api<SocialPostMediaResponse>(
        `${postsBasePath(workspaceId)}/${postId}/media`,
        {
          method: 'POST',
          body: formData,
        },
      );
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: socialPostKeys.all(workspaceId),
      });
    },
    onError: (error) =>
      toast.error(toErrorMessage(error, t('social.toast.mediaUploadError'))),
  });
}

/**
 * Files currently uploading for a given post. Reads the shared mutation
 * cache instead of local state, so it stays correct even if several files
 * are attached at once from `SocialPostMediaList.vue`.
 */
export function usePendingSocialPostMediaUploads(
  postId: MaybeRefOrGetter<string | null>,
) {
  const pending = useMutationState({
    filters: { mutationKey: socialPostKeys.mediaUpload(), status: 'pending' },
    select: (mutation) =>
      mutation.state.variables as UploadSocialPostMediaVariables | undefined,
  });

  return computed(() =>
    pending.value.filter((variables) => variables?.postId === toValue(postId)),
  );
}

export function useUpdateSocialPostMediaAltText() {
  const { $api } = useNuxtApp();
  const workspaceId = useActiveWorkspaceId();
  const queryClient = useQueryClient();
  const { t } = useI18n();

  return useMutation<
    SocialPostMediaResponse,
    unknown,
    { postId: string; mediaId: string; altText: string }
  >({
    mutationFn: ({ postId, mediaId, altText }) =>
      $api<SocialPostMediaResponse>(
        `${postsBasePath(workspaceId)}/${postId}/media/${mediaId}`,
        {
          method: 'PATCH',
          body: { altText },
        },
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: socialPostKeys.all(workspaceId),
      });
    },
    onError: (error) =>
      toast.error(toErrorMessage(error, t('social.toast.mediaAltTextError'))),
  });
}

export function useDeleteSocialPostMedia() {
  const { $api } = useNuxtApp();
  const workspaceId = useActiveWorkspaceId();
  const queryClient = useQueryClient();
  const { t } = useI18n();

  return useMutation<void, unknown, { postId: string; mediaId: string }>({
    mutationFn: ({ postId, mediaId }) =>
      $api<void>(`${postsBasePath(workspaceId)}/${postId}/media/${mediaId}`, {
        method: 'DELETE',
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: socialPostKeys.all(workspaceId),
      });
    },
    onError: (error) =>
      toast.error(toErrorMessage(error, t('social.toast.mediaDeleteError'))),
  });
}
