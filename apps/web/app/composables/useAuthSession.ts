import type { AuthSession } from '@repo/auth/client';

const AUTH_SESSION_STATE_KEY = 'auth-session';

/** `ok: false` means the request failed, which must never be treated as logged out. */
type AuthSessionFetchResult =
  | { ok: true; session: AuthSession | null }
  | { ok: false };

function useAuthSessionState() {
  return useState<AuthSession | null>(AUTH_SESSION_STATE_KEY, () => null);
}

export async function getAuthSession(): Promise<AuthSessionFetchResult> {
  const authClient = useAuth();

  try {
    const result = await authClient.getSession();
    return { ok: true, session: result.data ?? null };
  } catch {
    return { ok: false };
  }
}

/** The only writer of the session. Called by the auth middleware, never by components. */
export async function refreshAuthSession(): Promise<AuthSessionFetchResult> {
  const result = await getAuthSession();

  if (result.ok) {
    useAuthSessionState().value = result.session;
  }

  return result;
}

export function useAuthSession() {
  return readonly(useAuthSessionState());
}
