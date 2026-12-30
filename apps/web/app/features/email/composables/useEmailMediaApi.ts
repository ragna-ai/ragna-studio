import { useQuery } from '@tanstack/vue-query';
import type { MediaListResponse } from '~/features/email/types';
import { usePersonalWorkspace } from '~/features/workspace/composables/usePersonalWorkspace';

/** No pagination yet: workspace libraries are small. */
export function useGetWorkspaceMedia(options: {
  enabled: MaybeRefOrGetter<boolean>;
}) {
  const { $api } = useNuxtApp();
  const { personalWorkspaceId: workspaceId } = usePersonalWorkspace();
  return useQuery<MediaListResponse>({
    queryKey: ['media', workspaceId, 'list'],
    queryFn: ({ signal }) =>
      $api<MediaListResponse>(`/workspace/${toValue(workspaceId)}/media`, {
        method: 'GET',
        signal,
      }),
    enabled: () => !!toValue(workspaceId) && toValue(options.enabled),
  });
}
