import { db, sql } from '@repo/database';
import { assertConnectedToTestDatabase } from '../db/db-guard';

/** testUtils can't expire a session, so backdate it with raw SQL. */
export async function expireSession({ userId }: { userId: string }): Promise<void> {
  await assertConnectedToTestDatabase();

  await db.execute(
    sql`update sessions set expires_at = now() - interval '1 day' where user_id = ${userId}`,
  );
}
