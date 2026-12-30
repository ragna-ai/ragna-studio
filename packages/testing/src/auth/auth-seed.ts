import { auth } from '@repo/auth/server';
import {
  createWorkspace,
  db,
  deleteOrganizationById,
  PERSONAL_WORKSPACE_NAME,
  getOrganizationIdByUserId,
} from '@repo/database';
import {
  organizationMember,
  workspace,
  WORKSPACE_VISIBILITY_ORGANIZATION,
  WORKSPACE_VISIBILITY_PERSONAL,
  type Workspace,
} from '@repo/database/schema';
import type { TestHelpers } from 'better-auth/plugins';

export interface SeededAuthenticatedUser {
  userId: string;
  /** Open to everyone in the organization. */
  workspaceId: string;
  /** Nobody else can open it. */
  personalWorkspaceId: string;
  /** For the `Cookie` header of `app.request()`. */
  cookieHeader: string;
}

export interface SeedAuthenticatedUserOptions {
  /** Random by default. Pass one to sign up as an invited email. */
  email?: string;
}

async function getTestHelpers(): Promise<TestHelpers> {
  const { test } = await auth.$context;

  if (!test) {
    throw new Error(
      'auth.$context.test is undefined: the testUtils plugin only registers when config.isTest ' +
        'is true, so NODE_ENV must be "test" before @repo/auth loads (Bun sets this ' +
        'automatically for `bun test`; see apps/api/test/README.md).',
    );
  }

  return test;
}

async function findPersonalWorkspace({ userId }: { userId: string }): Promise<Workspace> {
  const personalWorkspace = await db.query.workspace.findFirst({
    where: { personalUserId: userId },
  });
  if (!personalWorkspace) {
    throw new Error(`User ${userId} has no personal workspace.`);
  }
  return personalWorkspace;
}

async function findSharedWorkspace({
  organizationId,
}: {
  organizationId: string;
}): Promise<Workspace | null> {
  const sharedWorkspace = await db.query.workspace.findFirst({
    where: { organizationId, visibility: WORKSPACE_VISIBILITY_ORGANIZATION },
    orderBy: (t, { asc }) => asc(t.createdAt),
  });
  return sharedWorkspace ?? null;
}

/** No email/password provider, so uses better-auth's testUtils. Its user hook already creates the workspace and queues the email. */
export async function seedAuthenticatedUser({
  email = `test-${crypto.randomUUID()}@example.com`,
}: SeedAuthenticatedUserOptions = {}): Promise<SeededAuthenticatedUser> {
  const test = await getTestHelpers();

  const draftUser = test.createUser({ id: Bun.randomUUIDv7(), email });
  const seededUser = await test.saveUser(draftUser);

  const organizationId = await getOrganizationIdByUserId({ userId: seededUser.id });
  if (!organizationId) {
    throw new Error('Expected the user-create databaseHook to have created an organization.');
  }

  const personalWorkspace = await findPersonalWorkspace({ userId: seededUser.id });
  // An invitee's organization already has its shared workspace.
  const sharedWorkspace =
    (await findSharedWorkspace({ organizationId })) ??
    (await createWorkspace({ organizationId, name: 'Shared' }));

  const authHeaders = await test.getAuthHeaders({ userId: seededUser.id });
  const cookieHeader = authHeaders.get('cookie');

  if (!cookieHeader) {
    throw new Error('better-auth did not return a session cookie');
  }

  return {
    userId: seededUser.id,
    workspaceId: sharedWorkspace.id,
    personalWorkspaceId: personalWorkspace.id,
    cookieHeader,
  };
}

export async function deleteSeededUser({ userId }: { userId: string }): Promise<void> {
  const test = await getTestHelpers();
  await test.deleteUser(userId);
}

export interface SeedOrganizationMemberParams {
  organizationId: string;
  role: string;
}

/** Membership is inserted before the session is minted, so `activeOrganizationId` is the target. */
export async function seedOrganizationMember({
  organizationId,
  role,
}: SeedOrganizationMemberParams): Promise<SeededAuthenticatedUser> {
  const test = await getTestHelpers();

  const seededUser = await test.saveUser(
    test.createUser({ id: Bun.randomUUIDv7(), email: `test-${crypto.randomUUID()}@example.com` }),
  );

  const ownOrganizationId = await getOrganizationIdByUserId({ userId: seededUser.id });
  if (ownOrganizationId) await deleteOrganizationById({ organizationId: ownOrganizationId });
  await db
    .insert(organizationMember)
    .values({ organizationId, userId: seededUser.id, role, createdAt: new Date() });

  const sharedWorkspace = await findSharedWorkspace({ organizationId });
  if (!sharedWorkspace) {
    throw new Error(`Organization ${organizationId} has no shared workspace.`);
  }
  const [personalWorkspace] = await db
    .insert(workspace)
    .values({
      organizationId,
      name: PERSONAL_WORKSPACE_NAME,
      visibility: WORKSPACE_VISIBILITY_PERSONAL,
      personalUserId: seededUser.id,
    })
    .returning();
  if (!personalWorkspace) {
    throw new Error('Failed to create the personal workspace of the seeded member.');
  }

  const authHeaders = await test.getAuthHeaders({ userId: seededUser.id });
  const cookieHeader = authHeaders.get('cookie');
  if (!cookieHeader) {
    throw new Error('better-auth did not return a session cookie');
  }

  return {
    userId: seededUser.id,
    workspaceId: sharedWorkspace.id,
    personalWorkspaceId: personalWorkspace.id,
    cookieHeader,
  };
}
