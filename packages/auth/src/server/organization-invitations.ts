import { config } from '@repo/config';
import {
  getMembershipByUserId,
  getOrganizationIdByUserId,
  getUserByEmail,
  getUserById,
  hasOrganizationRole,
  ORGANIZATION_ADMIN_ROLE,
  ORGANIZATION_OWNER_ROLE,
} from '@repo/database';
import { logger } from '@repo/logger';
import { INVITATION_EMAIL_JOB, invitationEmailJobSchema, queue } from '@repo/queue';
import { APIError, getSessionFromCtx } from 'better-auth/api';
import { readStoredLocale } from './user-locale';
import type { AuthHookContext } from './auth-hooks';
import { isLoginEmailAllowed } from './login-allowlist';

interface CreatedInvitation {
  email: string;
  role: string;
}

interface InvitationToValidate {
  invitation: CreatedInvitation;
}

interface InvitationEmailInput {
  id: string;
  email: string;
  inviter: { user: { id: string; name: string } };
  organization: { name: string };
}

interface RoleChange {
  newRole: string;
}

function rejectInvitation(message: string): never {
  throw new APIError('BAD_REQUEST', { message });
}

function rejectOwnerRole(organizationRole: string): void {
  if (hasOrganizationRole(organizationRole, ORGANIZATION_OWNER_ROLE)) {
    rejectInvitation('The owner role cannot be granted. Transfer ownership instead.');
  }
}

export async function validateInvitation({ invitation }: InvitationToValidate): Promise<void> {
  rejectOwnerRole(invitation.role);

  const email = invitation.email.toLowerCase();
  if (!isLoginEmailAllowed(email)) {
    rejectInvitation('This email is not permitted to sign in.');
  }

  const existingUser = await getUserByEmail({ email });
  if (!existingUser) return;
  if (existingUser.deletedAt) {
    rejectInvitation("This person's account is scheduled for deletion.");
  }
  rejectInvitation('This person already has an account.');
}

interface InviteMemberBody {
  email: string;
  organizationId?: string;
}

function readInviteMemberBody(body: unknown): InviteMemberBody | null {
  if (typeof body !== 'object' || body === null) return null;
  const { email, organizationId } = body as Record<string, unknown>;
  if (typeof email !== 'string') return null;
  return { email, organizationId: typeof organizationId === 'string' ? organizationId : undefined };
}

/** Must run before the route, which answers "already a member" first. */
export async function rejectInvitingRemovedMember(ctx: AuthHookContext): Promise<void> {
  const body = readInviteMemberBody(ctx.body);
  const session = await getSessionFromCtx(ctx);
  if (!body || !session) return;

  const membership = await getMembershipByUserId({ userId: session.user.id });
  const organizationId = body.organizationId ?? membership?.organizationId;
  if (!membership || membership.organizationId !== organizationId) return;
  const mayInvite =
    hasOrganizationRole(membership.organizationRole, ORGANIZATION_OWNER_ROLE) ||
    hasOrganizationRole(membership.organizationRole, ORGANIZATION_ADMIN_ROLE);
  if (!mayInvite) return;

  const invitee = await getUserByEmail({ email: body.email.toLowerCase() });
  if (!invitee?.deletedAt) return;
  if ((await getOrganizationIdByUserId({ userId: invitee.id })) !== organizationId) return;

  rejectInvitation('This person was removed. Restore them in the member list.');
}

export async function rejectOwnerRoleChange({ newRole }: RoleChange): Promise<void> {
  rejectOwnerRole(newRole);
}

export async function enqueueInvitationEmail({
  id,
  email,
  inviter,
  organization,
}: InvitationEmailInput): Promise<void> {
  try {
    // Loaded by id: the plugin's inviter may lack additional fields.
    const inviterUser = await getUserById({ userId: inviter.user.id });
    await queue.email().add(
      INVITATION_EMAIL_JOB,
      invitationEmailJobSchema.parse({
        email,
        inviterName: inviter.user.name,
        organizationName: organization.name,
        locale: readStoredLocale(inviterUser?.locale),
        url: `${config.appUrl}/auth/login?invitation=${id}`,
      }),
    );
  } catch (error) {
    logger.error('Failed to enqueue invitation email', { invitationId: id, error });
  }
}
