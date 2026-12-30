import { oauthProviderClient } from '@better-auth/oauth-provider/client';
import { passkeyClient } from '@better-auth/passkey/client';
import { adminClient, lastLoginMethodClient, organizationClient } from 'better-auth/client/plugins';
import { createAuthClient } from 'better-auth/vue';
import type { PasskeyActions, PasskeySignIn } from './passkeys';

/** `redirect` is boolean in the installed types, not just `true`. */
export interface OAuthConsentAcceptResult {
  redirect: boolean;
  url: string;
}
export interface OAuthConsentAcceptResponse {
  data: OAuthConsentAcceptResult | null;
  error: { code?: string; message?: string; status: number; statusText: string } | null;
}

/** Shapes verified against better-auth 1.7.7 organization routes. */
export type OrganizationAssignableRole = 'admin' | 'member';

export interface AuthErrorBody {
  code?: string;
  message?: string;
  status: number;
  statusText: string;
}
export interface AuthResult<T> {
  data: T | null;
  error: AuthErrorBody | null;
}

/** better-auth types dates as Date, but they arrive as ISO strings. */
export type AuthDate = Date | string;

export interface OrganizationInvitationRecord {
  id: string;
  email: string;
  role: string;
  organizationId: string;
  inviterId: string;
  status: 'pending' | 'accepted' | 'rejected' | 'canceled';
  expiresAt: AuthDate;
  createdAt: AuthDate;
}
export interface OrganizationActions {
  inviteMember: (data: {
    email: string;
    role: OrganizationAssignableRole;
  }) => Promise<AuthResult<OrganizationInvitationRecord>>;
  cancelInvitation: (data: {
    invitationId: string;
  }) => Promise<AuthResult<OrganizationInvitationRecord>>;
  listInvitations: () => Promise<AuthResult<OrganizationInvitationRecord[]>>;
  update: (data: { data: { name: string } }) => Promise<AuthResult<{ id: string; name: string }>>;
  updateMemberRole: (data: {
    memberId: string;
    role: OrganizationAssignableRole;
  }) => Promise<AuthResult<{ id: string; role: string }>>;
}

/** The plugin-aware client type isn't portable (better-auth#6565, TS2883), so plugin methods are hand-added. `hydrateSession` is omitted as the admin fields break its signature. */
export type AuthClient = Omit<ReturnType<typeof createAuthClient>, 'hydrateSession'> & {
  getLastUsedLoginMethod: () => string | null;
  isLastUsedLoginMethod: (method: string) => boolean;
  clearLastUsedLoginMethod: () => void;
  organization: OrganizationActions;
  passkey: PasskeyActions;
  signIn: ReturnType<typeof createAuthClient>['signIn'] & PasskeySignIn;
  oauth2: {
    consent: (data: { accept: boolean }) => Promise<OAuthConsentAcceptResponse>;
  };
};
type BaseAuthSession = ReturnType<typeof createAppAuthClient>['$Infer']['Session'];

/** Added by hand because the base type knows no server additional fields. */
export type AuthSession = BaseAuthSession & {
  user: BaseAuthSession['user'] & { locale?: string | null };
};

/** One instance for sign-in, session and sign-out keeps the OAuth state cookie consistent. */
export function createAppAuthClient(options?: Parameters<typeof createAuthClient>[0]): AuthClient {
  return createAuthClient({
    ...options,
    plugins: [
      adminClient(),
      lastLoginMethodClient(),
      oauthProviderClient(),
      organizationClient(),
      passkeyClient(),
    ],
  });
}
