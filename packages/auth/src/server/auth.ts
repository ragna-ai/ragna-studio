import { cimd } from '@better-auth/cimd';
import { fetchClientMetadataResource } from '@better-auth/cimd/node';
import { mcp } from '@better-auth/mcp';
import { config } from '@repo/config';
import {
  createOrganizationForUser,
  db,
  getOrganizationIdByUserId,
  getUserById,
  joinOrganizationFromPendingInvitation,
  MEMBER_REMOVED_BAN_REASON,
  ORGANIZATION_DELETED_BAN_REASON,
} from '@repo/database';
import * as schema from '@repo/database/schema';
import { logger } from '@repo/logger';
import { queue, WELCOME_EMAIL_JOB, welcomeEmailJobSchema } from '@repo/queue';
import { betterAuth } from 'better-auth';
import { APIError, getOAuthState } from 'better-auth/api';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { admin, jwt, lastLoginMethod, organization, testUtils } from 'better-auth/plugins';
import { passkey } from '@better-auth/passkey';
import { afterAuthHook, beforeAuthHook } from './auth-hooks';
import { isLoginEmailAllowed } from './login-allowlist';
import {
  enqueueInvitationEmail,
  rejectOwnerRoleChange,
  validateInvitation,
} from './organization-invitations';
import { validateOrganizationName } from './organization-name';
import { prepareUserRemoval } from './organization-removal';
import { pickUserLocale, readStoredLocale } from './user-locale';
import { shortenUserName } from './user-name';

// offline_access only gates refresh tokens; real permissions come from mcp_settings.
const MCP_SCOPES = ['mcp', 'offline_access'] as const;

const DEFAULT_BANNED_MESSAGE =
  'You have been banned from this application. Please contact support if you believe this is an error.';

const BANNED_MESSAGES: Record<string, string> = {
  [MEMBER_REMOVED_BAN_REASON]: 'You were removed from your organization.',
  [ORGANIZATION_DELETED_BAN_REASON]: 'Your organization is scheduled for deletion.',
};

function bannedUserMessageFor({ banReason }: { banReason?: string | null }): string {
  return (banReason ? BANNED_MESSAGES[banReason] : undefined) ?? DEFAULT_BANNED_MESSAGE;
}

interface SessionToCreate {
  userId: string;
}

// Runs for every sign-in method, so the allowlist covers passkeys too.
async function prepareSession<T extends SessionToCreate>(session: T) {
  const user = await getUserById({ userId: session.userId });
  if (!isLoginEmailAllowed(user?.email)) {
    throw new APIError('FORBIDDEN', {
      message: 'This email is not permitted to sign in.',
      code: 'email_not_allowed',
    });
  }
  const activeOrganizationId = await getOrganizationIdByUserId({ userId: session.userId });
  return { data: { ...session, activeOrganizationId } };
}

export const auth = betterAuth({
  // testUtils only adds ctx.test so tests can mint sessions. Off outside tests.
  plugins: [
    // Conditional plugins go last: a spread before this drops all plugin types.
    admin({ bannedUserMessage: bannedUserMessageFor }),
    lastLoginMethod(),
    passkey({
      rpID: config.appHostname,
      rpName: 'RAGNA Studio',
      origin: config.appOrigin,
      authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
    }),
    organization({
      allowUserToCreateOrganization: false,
      disableOrganizationDeletion: true,
      schema: { member: { modelName: 'organizationMember' } },
      sendInvitationEmail: enqueueInvitationEmail,
      organizationHooks: {
        beforeCreateInvitation: validateInvitation,
        beforeUpdateMemberRole: rejectOwnerRoleChange,
        beforeUpdateOrganization: validateOrganizationName,
      },
    }),
    ...(config.mcpEnabled
      ? [
          jwt(),
          mcp({
            loginPage: `${config.appUrl}/auth/login`,
            consentPage: `${config.appUrl}/oauth/consent`,
            resource: config.mcpResourceUrl,
            scopes: [...MCP_SCOPES],
            accessTokenExpiresIn: config.mcpAccessTokenTtlSeconds,
            refreshTokenExpiresIn: config.mcpRefreshTokenTtlSeconds,
            allowDynamicClientRegistration: false,
          }),
          cimd({
            fetchClientMetadataResource,
            metadataProfile: 'mcp-2026-07-28',
            isMetadataDocumentUrlAllowed: (clientIdUrl) =>
              config.mcpAllowedClientIds.includes(clientIdUrl),
          }),
        ]
      : []),
    ...(config.isTest ? [testUtils()] : []),
  ],
  disabledPaths: [
    '/organization/accept-invitation',
    '/organization/leave',
    '/organization/remove-member',
    // Names change through PATCH /user/profile, which validates them.
    '/update-user',
  ],
  baseURL: config.apiBaseUrl.replace(/\/$/, ''),
  basePath: '/auth',
  trustedOrigins: [...config.trustedOrigins, config.appOrigin, 'https://appleid.apple.com'],
  database: drizzleAdapter(db, {
    provider: 'pg',
    schema,
    transaction: true,
  }),
  socialProviders: {
    google: {
      clientId: config.googleClientId,
      clientSecret: config.getSecret('GOOGLE_CLIENT_SECRET'),
    },
    microsoft: {
      clientId: config.microsoftClientId,
      clientSecret: config.getSecret('MICROSOFT_CLIENT_SECRET'),
      tenantId: config.microsoftTenantId,
      // Entra sends no email_verified; xms_edov is Microsoft's nOAuth-safe signal.
      mapProfileToUser: (profile) => ({ emailVerified: profile.xms_edov === true }),
    },
  },
  // Off in tests, which sign in far more often than the limit allows.
  rateLimit: { enabled: !config.isTest },
  hooks: { before: beforeAuthHook, after: afterAuthHook },
  user: {
    // Read-only: the language changes through PATCH /user/profile.
    additionalFields: {
      locale: { type: 'string', required: false, input: false },
    },
    // Also runs on later OAuth sign-ins, so removing an email from the allowlist locks that user out.
    validateUserInfo:
      config.allowedLoginEmails.length > 0
        ? ({ user }) => {
            if (isLoginEmailAllowed(user.email)) return;
            return {
              error: 'email_not_allowed',
              errorDescription: 'This email is not permitted to sign in.',
            };
          }
        : undefined,
  },
  account: {
    encryptOAuthTokens: true,
    accountLinking: {
      enabled: true,
      allowDifferentEmails: false,
    },
  },
  databaseHooks: {
    user: {
      create: {
        // Only on sign-up, so later sign-ins never overwrite the language.
        before: async (user, context) => {
          const oauthState = context ? await getOAuthState() : null;
          const acceptLanguage =
            context?.request?.headers.get('accept-language') ??
            context?.headers?.get('accept-language');
          return {
            data: {
              ...user,
              name: shortenUserName(user.name),
              locale: pickUserLocale({ requested: oauthState?.locale, acceptLanguage }),
            },
          };
        },
        after: async (user) => {
          // Everyone belongs to exactly one organization with a workspace.
          const joinedInvitingOrganization = await joinOrganizationFromPendingInvitation({
            userId: user.id,
            email: user.email,
          });
          if (!joinedInvitingOrganization) {
            await createOrganizationForUser({ userId: user.id, userName: user.name });
          }

          try {
            await queue.email().add(
              WELCOME_EMAIL_JOB,
              welcomeEmailJobSchema.parse({
                email: user.email,
                name: user.name,
                locale: readStoredLocale(user.locale),
              }),
            );
          } catch (error) {
            logger.error('Failed to enqueue welcome email', { userId: user.id, error });
          }
        },
      },
      delete: {
        before: async (user) => {
          await prepareUserRemoval({ userId: user.id });
        },
      },
    },
    session: {
      create: {
        before: prepareSession,
      },
    },
  },
  advanced: {
    database: {
      generateId: false,
    },
    ipAddress: {
      // A single header, set by the proxy in front, with no fallback.
      ipAddressHeaders: [config.trustedClientIpHeader],
    },
    cookiePrefix: 'app',
    // Lets app.* and api.* subdomains share cookies.
    ...(config.cookieDomain
      ? { crossSubDomainCookies: { enabled: true, domain: config.cookieDomain } }
      : {}),
  },
  telemetry: {
    enabled: false,
  },
});
