interface SignInRedirect {
  resolveSignInTarget: () => string;
  resolveSignInErrorTarget: () => string;
}

export function useSignInRedirect(): SignInRedirect {
  const route = useRoute();
  const {
    public: { apiBaseUrl },
  } = useRuntimeConfig();

  const isOAuthAuthorizeResume = computed(
    () =>
      typeof route.query.client_id === 'string' &&
      typeof route.query.sig === 'string',
  );

  // Absolute, because a relative path would resolve against the API origin.
  function resolveSignInTarget(): string {
    return isOAuthAuthorizeResume.value
      ? `${apiBaseUrl}/auth/oauth2/authorize${window.location.search}`
      : `${window.location.origin}/`;
  }

  function resolveSignInErrorTarget(): string {
    return `${window.location.origin}/auth/login${window.location.search}`;
  }

  return { resolveSignInTarget, resolveSignInErrorTarget };
}
