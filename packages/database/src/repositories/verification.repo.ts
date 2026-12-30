import { lt } from 'drizzle-orm';
import { db } from '../db';
import { verification } from '../schema';

/** better-auth never sweeps expired verification rows. */
export async function deleteExpiredVerifications(): Promise<number> {
  const deletedVerifications = await db
    .delete(verification)
    .where(lt(verification.expiresAt, new Date()))
    .returning({ id: verification.id });

  return deletedVerifications.length;
}
