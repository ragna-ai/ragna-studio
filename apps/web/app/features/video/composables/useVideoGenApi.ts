import type { QueryOptionOverrides } from '~/lib/query-options';
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query';
import { toast } from '~/lib/toast';
import { toErrorMessage } from '~/lib/api-error';

type WorkspaceId = MaybeRefOrGetter<string | null | undefined>;

interface GenVideoListParams {
  page?: number;
  limit?: number;
  sort?: 'asc' | 'desc';
}

export const videoGenKeys = {
  all: (workspaceId: WorkspaceId) => ['gen-videos', workspaceId] as const,
  list: (workspaceId: WorkspaceId, params: GenVideoListParams) =>
    ['gen-videos', workspaceId, 'list', params] as const,
  create: () => ['gen-videos', 'create'] as const,
  enhance: () => ['gen-videos', 'enhance'] as const,
  frameUpload: () => ['gen-videos', 'frame-upload'] as const,
  delete: () => ['gen-videos', 'delete'] as const,
};

/** Kept in sync by hand with @repo/ai: importing it would pull the server-only AI SDK into the browser. */
export const videoGenProviders = ['google-vertex', 'bfl'] as const;
export type VideoGenProvider = (typeof videoGenProviders)[number];

export const videoGenAspectRatios = [
  '21:9',
  '2:1',
  '16:9',
  '4:3',
  '1:1',
  '3:4',
  '9:16',
  'auto',
] as const;
export type VideoGenAspectRatio = (typeof videoGenAspectRatios)[number];

export const videoGenResolutions = ['720p', '1080p'] as const;
export type VideoGenResolution = (typeof videoGenResolutions)[number];

export const videoGenDurations = [4, 6, 8] as const;

export interface VideoGenCapability {
  aspectRatios: readonly VideoGenAspectRatio[];
  resolutionsByAspectRatio: Partial<
    Record<VideoGenAspectRatio, readonly VideoGenResolution[]>
  >;
  durationRange: { min: number; max: number };
  supportsSeed: boolean;
  supportsNegativePrompt: boolean;
  supportsDraft: boolean;
}

/** Mirrors @repo/ai's videoGenCapabilities. Presentation only, the server enforces the same map. */
export const videoGenCapabilities: Record<
  VideoGenProvider,
  VideoGenCapability
> = {
  'google-vertex': {
    aspectRatios: ['16:9', '9:16'],
    resolutionsByAspectRatio: {
      '16:9': ['720p', '1080p'],
      '9:16': ['720p'],
    },
    durationRange: { min: 4, max: 8 },
    supportsSeed: true,
    supportsNegativePrompt: true,
    supportsDraft: false,
  },
  bfl: {
    aspectRatios: ['21:9', '2:1', '16:9', '4:3', '1:1', '3:4', '9:16', 'auto'],
    resolutionsByAspectRatio: {
      '21:9': ['720p', '1080p'],
      '2:1': ['720p', '1080p'],
      '16:9': ['720p', '1080p'],
      '4:3': ['720p', '1080p'],
      '1:1': ['720p', '1080p'],
      '3:4': ['720p', '1080p'],
      '9:16': ['720p', '1080p'],
      auto: ['720p', '1080p'],
    },
    durationRange: { min: 5, max: 20 },
    supportsSeed: false,
    supportsNegativePrompt: false,
    supportsDraft: true,
  },
};

const DEFAULT_CAPABILITY_PROVIDER: VideoGenProvider = 'google-vertex';

/** Vertex is the fallback, so the form renders before a model is selected. */
export function getVideoGenCapability(
  provider: string | undefined,
): VideoGenCapability {
  if (provider === 'google-vertex' || provider === 'bfl') {
    return videoGenCapabilities[provider];
  }
  return videoGenCapabilities[DEFAULT_CAPABILITY_PROVIDER];
}

export function getSupportedResolutions(
  provider: string | undefined,
  aspectRatio: VideoGenAspectRatio,
): readonly VideoGenResolution[] {
  return (
    getVideoGenCapability(provider).resolutionsByAspectRatio[aspectRatio] ?? []
  );
}

export type GenVideoStatus = 'pending' | 'processing' | 'completed' | 'failed';

export type VideoFrameInput =
  | { origin: 'genImage'; genImageId: string }
  | { origin: 'upload'; mediaId: string };

export interface GeneratedVideo {
  id: string;
  prompt: string;
  status: GenVideoStatus;
  error: string | null;
  /** Nullable on the wire: the DB columns have no default. */
  aspectRatio: VideoGenAspectRatio | null;
  resolution: VideoGenResolution | null;
  duration: number | null;
  generateAudio: boolean;
  model: string;
  createdAt: string;
  videoUrl?: string;
  /** BFL: `isDraft` is a fast preview render. `parentGenVideoId` links an enhance row to its draft. */
  isDraft: boolean;
  parentGenVideoId: string | null;
  /** Display only: the server copies it from the draft onto the enhance row. */
  visibleWatermark: boolean;
}

export interface GenVideosResponse {
  genVideos: GeneratedVideo[];
  meta: { totalCount: number };
}

export interface GenerateVideoResponse {
  genVideo: GeneratedVideo;
}

export interface GenerateVideoBody {
  prompt: string;
  model?: string;
  provider?: string;
  aspectRatio: VideoGenAspectRatio;
  resolution: VideoGenResolution;
  duration: number;
  generateAudio: boolean;
  negativePrompt?: string;
  seed?: number;
  frame?: VideoFrameInput;
  draft?: boolean;
  visibleWatermark?: boolean;
}

export interface FrameUploadResponse {
  mediaId: string;
  imgUrl: string;
}

// Polling stands in for WS push.
const VIDEO_GEN_POLL_INTERVAL_MS = 5000;

function hasInFlightRow(genVideos: GeneratedVideo[]): boolean {
  return genVideos.some(
    (video) => video.status === 'pending' || video.status === 'processing',
  );
}

export function useGetGenVideos(
  params: GenVideoListParams = {},
  options: QueryOptionOverrides<GenVideosResponse> = {},
) {
  const { $api } = useNuxtApp();
  const workspaceId = useActiveWorkspaceId();
  return useQuery<GenVideosResponse>({
    queryKey: videoGenKeys.list(workspaceId, params),
    queryFn: ({ signal }) =>
      $api<GenVideosResponse>(`/workspace/${toValue(workspaceId)}/gen-video`, {
        method: 'GET',
        query: params,
        signal,
      }),
    enabled: () => !!toValue(workspaceId),
    refetchInterval: (query) => {
      const genVideos = query.state.data?.genVideos ?? [];
      return hasInFlightRow(genVideos) ? VIDEO_GEN_POLL_INTERVAL_MS : false;
    },
    ...options,
  });
}

export function useGenerateVideo() {
  const { $api } = useNuxtApp();
  const { t } = useI18n();
  const workspaceId = useActiveWorkspaceId();
  const queryClient = useQueryClient();
  return useMutation<GenerateVideoResponse, unknown, GenerateVideoBody>({
    mutationKey: videoGenKeys.create(),
    mutationFn: (body) =>
      $api<GenerateVideoResponse>(
        `/workspace/${toValue(workspaceId)}/gen-video`,
        {
          method: 'POST',
          body,
        },
      ),
    onSuccess: ({ genVideo }) => {
      queryClient.setQueriesData<GenVideosResponse>(
        { queryKey: videoGenKeys.all(workspaceId) },
        (old) =>
          old
            ? {
                genVideos: [genVideo, ...old.genVideos],
                meta: { totalCount: old.meta.totalCount + 1 },
              }
            : old,
      );
    },
    onError: (error) => {
      toast.error(toErrorMessage(error, t('videogen.toast.generateFailed')));
    },
  });
}

/** The server allows one enhance per draft (409). Refetch on failure, since the grid's check was stale. */
export function useEnhanceGenVideo() {
  const { $api } = useNuxtApp();
  const { t } = useI18n();
  const workspaceId = useActiveWorkspaceId();
  const queryClient = useQueryClient();
  return useMutation<GenerateVideoResponse, unknown, string>({
    mutationKey: videoGenKeys.enhance(),
    mutationFn: (genVideoId) =>
      $api<GenerateVideoResponse>(
        `/workspace/${toValue(workspaceId)}/gen-video/${genVideoId}/enhance`,
        { method: 'POST' },
      ),
    onSuccess: ({ genVideo }) => {
      queryClient.setQueriesData<GenVideosResponse>(
        { queryKey: videoGenKeys.all(workspaceId) },
        (old) =>
          old
            ? {
                genVideos: [genVideo, ...old.genVideos],
                meta: { totalCount: old.meta.totalCount + 1 },
              }
            : old,
      );
    },
    onError: (error) => {
      toast.error(toErrorMessage(error, t('videogen.toast.enhanceFailed')));
      queryClient.invalidateQueries({
        queryKey: videoGenKeys.all(workspaceId),
      });
    },
  });
}

export function useUploadVideoFrame() {
  const { $api } = useNuxtApp();
  const { t } = useI18n();
  const workspaceId = useActiveWorkspaceId();
  return useMutation<FrameUploadResponse, unknown, File>({
    mutationKey: videoGenKeys.frameUpload(),
    mutationFn: (file) => {
      const formData = new FormData();
      formData.append('file', file);
      return $api<FrameUploadResponse>(
        `/workspace/${toValue(workspaceId)}/gen-video/frame-upload`,
        { method: 'POST', body: formData },
      );
    },
    onError: (error) => {
      toast.error(toErrorMessage(error, t('videogen.toast.frameUploadFailed')));
    },
  });
}

export function useDeleteGenVideo() {
  const { $api } = useNuxtApp();
  const { t } = useI18n();
  const workspaceId = useActiveWorkspaceId();
  const queryClient = useQueryClient();
  return useMutation<void, unknown, string>({
    mutationKey: videoGenKeys.delete(),
    mutationFn: (genVideoId) =>
      $api<void>(`/workspace/${toValue(workspaceId)}/gen-video/${genVideoId}`, {
        method: 'DELETE',
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: videoGenKeys.all(workspaceId),
      });
    },
    onError: (error) => {
      toast.error(toErrorMessage(error, t('videogen.toast.deleteFailed')));
    },
  });
}
