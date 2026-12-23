import { db } from '@repo/database';
import { setTimeout as sleep } from 'node:timers/promises';

/** Postgres advisory lock key that serializes test runs on studio_test. */
export const TEST_SUITE_LOCK_KEY = 7_301_202_604;

const LOCK_POLL_INTERVAL_MS = 500;

/**
 * Every run truncates the shared studio_test database, so two concurrent runs
 * (e.g. the API and worker suites, or parallel agents in separate worktrees)
 * would wipe each other's rows. Takes a session-level advisory lock on a
 * dedicated connection and keeps it for the whole process. Postgres releases it
 * when the connection closes, even if the process is killed, so no stale-lock
 * handling is needed.
 *
 * Polls instead of blocking in `pg_advisory_lock`: a statement that stays open
 * keeps Postgres from cleaning up after the running suite's truncates.
 */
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
