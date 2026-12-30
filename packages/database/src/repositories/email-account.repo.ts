import { eq } from 'drizzle-orm';
import { db } from '../db';
import type { EmailAccount, NewEmailAccount } from '../schema';
import { emailAccount } from '../schema';

export type {
  EmailAccount,
  EmailAccountSyncState,
  EmailIntegrationId,
  NewEmailAccount,
} from '../schema';

export async function createEmailAccount(values: NewEmailAccount): Promise<EmailAccount> {
  const [created] = await db.insert(emailAccount).values(values).returning();

  if (!created) {
    throw new Error('Failed to create email account');
  }

  return created;
}

/** One row per user (unique index). */
export async function getEmailAccountByUserId({
  userId,
}: {
  userId: string;
}): Promise<EmailAccount | null> {
  const found = await db.query.emailAccount.findFirst({ where: { userId } });

  return found ?? null;
}

export async function getEmailAccountById({ id }: { id: string }): Promise<EmailAccount | null> {
  const found = await db.query.emailAccount.findFirst({ where: { id } });

  return found ?? null;
}

/** Skips 'reauth_required' accounts: their credentials are dead until the user reconnects. */
export async function listEmailAccountsDueForSync(): Promise<EmailAccount[]> {
  return db.query.emailAccount.findMany({
    where: {
      syncState: { ne: 'reauth_required' },
      user: {
        deletedAt: { isNull: true },
        NOT: { organizationMemberships: { organization: { deletedAt: { isNotNull: true } } } },
      },
    },
  });
}

export async function updateEmailAccountSettings({
  id,
  defaultAgentId,
}: {
  id: string;
  defaultAgentId: string | null;
}): Promise<EmailAccount | null> {
  const [updated] = await db
    .update(emailAccount)
    .set({ defaultAgentId })
    .where(eq(emailAccount.id, id))
    .returning();

  return updated ?? null;
}

type EmailAccountSyncFields = Partial<
  Pick<NewEmailAccount, 'syncState' | 'syncCursor' | 'lastSyncedAt'>
>;

/** A failed pass sends only `syncState: 'error'` and keeps the last good cursor. */
export async function updateEmailAccountSyncState({
  id,
  ...fields
}: { id: string } & EmailAccountSyncFields): Promise<EmailAccount | null> {
  const [updated] = await db
    .update(emailAccount)
    .set(fields)
    .where(eq(emailAccount.id, id))
    .returning();

  return updated ?? null;
}

export async function deleteEmailAccountById({ id }: { id: string }): Promise<void> {
  await db.delete(emailAccount).where(eq(emailAccount.id, id));
}
