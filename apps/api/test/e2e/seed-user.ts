import { db, getOrganizationIdByUserId, inArray } from '@repo/database';
import { user } from '@repo/database/schema';
import {
  seedAuthenticatedUser,
  seedOrganizationMember,
  seedCreditAccount,
  seedTokenPricedAiModel,
  truncateAllTables,
} from '@repo/testing';

interface SeedResult {
  cookieHeader: string;
  workspaceId: string;
  memberCookieHeader: string;
  memberWorkspaceId: string;
}

/** Empties the test database and seeds the language model all workers share. */
async function reset(): Promise<void> {
  await truncateAllTables();
  await seedTokenPricedAiModel({ displayName: 'E2E Model' });
}

/**
 * Seeds one signed-in user with a funded credit account, plus an organization
 * member without a management role. Both users have no stored language, like
 * accounts that existed before it was introduced. Emails are random, so every
 * call adds a separate pair. Prints the result.
 */
async function seedAccounts(): Promise<SeedResult> {
  const { userId, workspaceId, cookieHeader } = await seedAuthenticatedUser();
  await seedCreditAccount({ userId, balanceMicroCredits: 200_000_000n });
  const organizationId = await getOrganizationIdByUserId({ userId });
  if (!organizationId) throw new Error('Seeded user has no organization.');
  const member = await seedOrganizationMember({ organizationId, role: 'member' });
  await db
    .update(user)
    .set({ locale: null })
    .where(inArray(user.id, [userId, member.userId]));
  return {
    cookieHeader,
    workspaceId,
    memberCookieHeader: member.cookieHeader,
    memberWorkspaceId: member.workspaceId,
  };
}

const mode = process.argv[2];
if (mode === 'reset') {
  await reset();
  console.log('{}');
} else if (mode === 'accounts') {
  const accounts = await seedAccounts();
  console.log(JSON.stringify(accounts));
} else {
  throw new Error(`Unknown seed mode "${mode}". Use "reset" or "accounts".`);
}
process.exit(0);
