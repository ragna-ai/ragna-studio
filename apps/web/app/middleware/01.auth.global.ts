export default defineNuxtRouteMiddleware(async (to) => {
  const toPath = to.path.toLowerCase();
  if (toPath === '/auth' || toPath.startsWith('/auth/')) {
    return;
  }

  const result = await refreshAuthSession();

  if (result.ok && result.session) {
    return;
  }

  if (result.ok && !result.session) {
    return navigateTo('/auth/login');
  }

  // A failed request isn't authoritative: fail open only with a previously confirmed session.
  if (!useAuthSession().value) {
    return navigateTo('/auth/login');
  }
});
