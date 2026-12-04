import type { JobOutboxTransaction, OutboxJob } from '@repo/database';
import { insertOutboxJobs } from '@repo/database';
import type { JobsOptions } from 'bullmq';
import type { QueueName } from '../constants';

/** A job as the job builders in this package return it. */
export interface JobInput {
  name: string;
  data: unknown;
  opts?: JobsOptions;
}

/** The plain row the database stores for a job of this queue. */
export function toOutboxJob(queue: QueueName, job: JobInput): OutboxJob {
  return { queue, name: job.name, data: job.data, opts: { ...job.opts } };
}

/** Stores a job in the caller's transaction. The relay sends it to the queue after the commit. */
export async function enqueueInTx(
  tx: JobOutboxTransaction,
  queue: QueueName,
  job: JobInput,
): Promise<void> {
  await insertOutboxJobs(tx, [toOutboxJob(queue, job)]);
}
