import type { JobOutboxTransaction, OutboxJob } from '@repo/database';
import { insertOutboxJobs } from '@repo/database';
import type { JobsOptions } from 'bullmq';
import type { QueueName } from '../constants';

/** The shape this package's job builders return. */
export interface JobInput {
  name: string;
  data: unknown;
  opts?: JobsOptions;
}

export function toOutboxJob(queue: QueueName, job: JobInput): OutboxJob {
  return { queue, name: job.name, data: job.data, opts: { ...job.opts } };
}

/** The relay sends it after the commit. */
export async function enqueueInTx(
  tx: JobOutboxTransaction,
  queue: QueueName,
  job: JobInput,
): Promise<void> {
  await insertOutboxJobs(tx, [toOutboxJob(queue, job)]);
}
