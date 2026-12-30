import { db, sql } from '@repo/database';

// A transaction left open would block the next truncate.
const openTransactions: (() => Promise<void>)[] = [];

/** Holds the lock until `commit`. Requests meanwhile read the old data. */
export function holdLock(statement: ReturnType<typeof sql>) {
  const applied = Promise.withResolvers<void>();
  const released = Promise.withResolvers<void>();
  const committed = db.transaction(async (tx) => {
    await tx.execute(statement);
    applied.resolve();
    await released.promise;
  });
  const commit = () => {
    released.resolve();
    return committed;
  };
  openTransactions.push(commit);

  return { applied: applied.promise, commit };
}

export async function releaseHeldLocks(): Promise<void> {
  await Promise.all(openTransactions.splice(0).map((commit) => commit()));
}

/** Wait events while a write waits on a locked row. */
const ROW_WAIT_EVENTS = ['transactionid', 'tuple'];

/** Fixes the order of the queries. */
export async function untilQueriesWait(
  expected: number,
  waitEvents: string[],
  attemptsLeft = 400,
): Promise<void> {
  const result = await db.execute<{ count: number }>(
    sql`select count(*)::int as count from pg_stat_activity where datname = current_database() and wait_event in ${waitEvents}`,
  );
  if (result.rows[0]?.count === expected) return;
  if (attemptsLeft === 0) throw new Error(`never saw ${expected} waiting queries`);

  await Bun.sleep(5);
  return untilQueriesWait(expected, waitEvents, attemptsLeft - 1);
}

export function untilWritesWait(expected: number): Promise<void> {
  return untilQueriesWait(expected, ROW_WAIT_EVENTS);
}
