import { and, asc, isNull, lt, lte, min, sql } from 'drizzle-orm';
import { db } from '../db';
import type { JobOutboxRow } from '../schema';
import { jobOutbox } from '../schema';

export type { JobOutboxRow } from '../schema';

export type JobOutboxTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** A queue job as plain data: the database stores it, `@repo/queue` knows how to send it. */
export interface OutboxJob {
  queue: string;
  name: string;
  data: unknown;
  opts?: Record<string, unknown>;
}

/** Writes jobs inside the transaction that changes the data they belong to. */
export async function insertOutboxJobs(tx: JobOutboxTransaction, jobs: OutboxJob[]): Promise<void> {
  if (jobs.length === 0) return;
  await tx.insert(jobOutbox).values(
    jobs.map((job) => ({
      queue: job.queue,
      jobName: job.name,
      data: job.data,
      opts: job.opts ?? {},
    })),
  );
}

export interface JobOutboxFailure {
  id: string;
  error: string;
}

export interface JobOutboxSendResult {
  sentIds: string[];
  failures: JobOutboxFailure[];
}

export interface RelayJobOutboxBatchInput {
  limit: number;
  /** Rows that failed this many times are left alone. */
  maxAttempts: number;
  /** Sends the claimed rows to the queues. Runs while the rows are locked. */
  send: (rows: JobOutboxRow[]) => Promise<JobOutboxSendResult>;
}

export interface RelayJobOutboxBatchResult {
  claimedCount: number;
  sentCount: number;
  failedCount: number;
  /** Rows that used their last attempt in this batch. */
  deadRows: JobOutboxRow[];
}

const RETRY_BASE_SECONDS = 30;
const RETRY_CAP_SECONDS = 3600;

/**
 * Claims due rows with `FOR UPDATE SKIP LOCKED`, so concurrent relays never take the same row,
 * sends them, and records the outcome in the same transaction. A failed row waits with an
 * exponential backoff before its next attempt.
 */
export async function relayJobOutboxBatch({
  limit,
  maxAttempts,
  send,
}: RelayJobOutboxBatchInput): Promise<RelayJobOutboxBatchResult> {
  return db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(jobOutbox)
      .where(
        and(
          isNull(jobOutbox.sentAt),
          // available_at is rounded to milliseconds on write, possibly up; round now() the same way.
          lte(jobOutbox.availableAt, sql`now()::timestamp(3)`),
          lt(jobOutbox.attempts, maxAttempts),
        ),
      )
      .orderBy(asc(jobOutbox.id))
      .limit(limit)
      .for('update', { skipLocked: true });
    if (rows.length === 0) return { claimedCount: 0, sentCount: 0, failedCount: 0, deadRows: [] };

    const { sentIds, failures } = await send(rows);

    if (sentIds.length > 0) {
      await tx.execute(
        sql`UPDATE job_outbox SET sent_at = now() WHERE id IN (${sql.join(
          sentIds.map((id) => sql`${id}`),
          sql`, `,
        )})`,
      );
    }
    if (failures.length > 0) {
      await tx.execute(sql`
        UPDATE job_outbox AS o
        SET attempts = o.attempts + 1,
            last_error = f.error,
            available_at = now() + least(
              ${RETRY_CAP_SECONDS} * interval '1 second',
              ${RETRY_BASE_SECONDS} * interval '1 second' * power(2, o.attempts)
            )
        FROM (VALUES ${sql.join(
          failures.map((failure) => sql`(${failure.id}, ${failure.error})`),
          sql`, `,
        )}) AS f(id, error)
        WHERE o.id = f.id
      `);
    }

    const failedIds = new Set(failures.map((failure) => failure.id));
    const deadRows = rows.filter((row) => failedIds.has(row.id) && row.attempts + 1 >= maxAttempts);
    return {
      claimedCount: rows.length,
      sentCount: sentIds.length,
      failedCount: failures.length,
      deadRows,
    };
  });
}

/** Deletes up to `limit` rows sent before `before`. Returns how many went. */
export async function deleteSentJobOutboxRows({
  before,
  limit,
}: {
  before: Date;
  limit: number;
}): Promise<number> {
  const result = await db.execute<{ id: string }>(sql`
    DELETE FROM job_outbox
    WHERE id IN (
      SELECT id FROM job_outbox WHERE sent_at < ${before} ORDER BY id LIMIT ${limit}
    )
    RETURNING id
  `);
  return result.rows.length;
}

/** Creation time of the oldest row that is still waiting and not dead. Null when none waits. */
export async function getOldestPendingJobOutboxCreatedAt({
  maxAttempts,
}: {
  maxAttempts: number;
}): Promise<Date | null> {
  const [row] = await db
    .select({ createdAt: min(jobOutbox.createdAt) })
    .from(jobOutbox)
    .where(and(isNull(jobOutbox.sentAt), lt(jobOutbox.attempts, maxAttempts)));
  return row?.createdAt ?? null;
}
