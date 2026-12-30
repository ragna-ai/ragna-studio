import { db } from '@repo/database';
import { setTimeout as sleep } from 'node:timers/promises';

/** Advisory lock key that serializes test runs. */
export const TEST_SUITE_LOCK_KEY = 7_301_202_604;

const LOCK_POLL_INTERVAL_MS = 500;

/** Concurrent runs would wipe each other's rows. Polls, since a blocking lock statement stops Postgres cleaning up truncates. */
export async function acquireTestSuiteLock(): Promise<void> {
  const lockSession = await db.$client.connect();

  async function tryLock(): Promise<boolean> {
    const attempt = await lockSession.query<{ locked: boolean }>(
      'select pg_try_advisory_lock($1) as locked',
      [TEST_SUITE_LOCK_KEY],
    );
    return attempt.rows[0]?.locked === true;
  }

  if (await tryLock()) return;

  console.log('Waiting for another test run to finish...');
  do {
    await sleep(LOCK_POLL_INTERVAL_MS);
  } while (!(await tryLock()));
}
