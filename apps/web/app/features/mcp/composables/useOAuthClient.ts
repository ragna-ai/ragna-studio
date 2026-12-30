import { useQuery } from '@tanstack/vue-query';

/** Only the fields the consent page uses are typed. */
export interface OAuthClientPublicInfo {
  client_id: string;
  client_name?: string;
}

export function useGetOAuthClientPublic(
  clientId: MaybeRefOrGetter<string | null>,
) {
  const { $api } = useNuxtApp();
  return useQuery<OAuthClientPublicInfo>({
    queryKey: ['mcp', 'oauth-client', clientId],
    queryFn: ({ signal }) =>
      $api<OAuthClientPublicInfo>('/auth/oauth2/public-client', {
        method: 'GET',
        query: { client_id: toValue(clientId) },
        signal,
      }),
    enabled: () => !!toValue(clientId),
    retry: false,
  });
}
