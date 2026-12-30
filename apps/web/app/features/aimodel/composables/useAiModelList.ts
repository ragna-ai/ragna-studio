import type { QueryOptionOverrides } from '~/lib/query-options';
import { useQuery } from '@tanstack/vue-query';

/** Fail closed: an absent flag means unavailable. Unseeded models are `{}`. */
export interface AiModelCapabilities {
  supportsNegativePrompt?: boolean;
  supportsSeed?: boolean;
  supportsReferenceImages?: boolean;
  maxReferenceImages?: number;
}

export interface AiModelListItem {
  id: string;
  provider: string;
  model: string;
  modality: string;
  displayName: string;
  capabilities: AiModelCapabilities;
}

export interface AiModelListResponse {
  models: AiModelListItem[];
  providers: Array<{ id: string; displayName: string }>;
}

export function useGetAllAiModels(
  options: QueryOptionOverrides<AiModelListResponse> = {},
) {
  const { $api } = useNuxtApp();
  return useQuery<AiModelListResponse>({
    queryKey: ['aimodels'],
    queryFn: ({ signal }) =>
      $api<AiModelListResponse>('/aimodel', {
        method: 'GET',
        signal,
      }),
    placeholderData: (prev) => prev,
    ...options,
  });
}
