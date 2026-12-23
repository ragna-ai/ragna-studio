import { createAppAuthClient } from '@repo/auth/client';
import { discardAllAutosaves } from '~/composables/autosave/keyed-autosave';

export default defineNuxtPlugin(() => {
  const {
    public: { apiBaseUrl },
  } = useRuntimeConfig();

  const authClient = createAppAuthClient({
    baseURL: apiBaseUrl,
    basePath: '/auth',
    fetchOptions: {
      credentials: 'include',
      // Every deliberate sign-out ends here, whichever button started it.
      onSuccess: ({ request }) => {
        if (String(request.url).endsWith('/auth/sign-out')) {
          discardAllAutosaves();
        }
      },
    },
  });

  return { provide: { authClient } };
});
