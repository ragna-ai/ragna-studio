import type { JobOutboxRow, JobOutboxSendResult } from '@repo/database';
import {
  deleteSentJobOutboxRows,
  getOldestPendingJobOutboxCreatedAt,
  relayJobOutboxBatch,
} from '@repo/database';
import { logger } from '@repo/logger';
import { tryCatch } from '@repo/utils';
import type { JobsOptions } from 'bullmq';
import type { QueueName } from '../constants';
import {
  AGENT_IMAGE_QUEUE,
  EMAIL_CLASSIFY_QUEUE,
  EMAIL_DRAFT_QUEUE,
  EMAIL_SYNC_QUEUE,
  EMAILS_QUEUE,
  GEN_IMAGES_QUEUE,
  GEN_VIDEOS_QUEUE,
  KNOWLEDGE_INDEX_SWITCH_QUEUE,
  KNOWLEDGE_INGESTION_QUEUE,
  MEDIA_TEXT_EXTRACTION_QUEUE,
  NOTIFICATIONS_QUEUE,
  ONBOARDINGS_QUEUE,
  PURGE_QUEUE,
  QUEUE_NAMES,
  TASK_RUNS_QUEUE,
  VISIBLE_WATERMARK_QUEUE,
  WORKFLOW_SCHEDULES_QUEUE,
  WORKFLOWS_QUEUE,
} from '../constants';
import { queue } from '../queues';

const BATCH_SIZE = 200;
const MAX_BATCHES_PER_RELAY = 20;
const MAX_ATTEMPTS = 10;
const SENT_ROW_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const CLEANUP_BATCH_SIZE = 1000;
const STALE_AFTER_MS = 10 * 60 * 1000;

export interface OutboxQueue {
  add(name: string, data: unknown, opts?: JobsOptions): Promise<unknown>;
  addBulk(jobs: { name: string; data: unknown; opts?: JobsOptions }[]): Promise<unknown>;
}

/** A queue name without an entry here fails type-checking. */
export const OUTBOX_QUEUES: Record<QueueName, () => OutboxQueue> = {
  [ONBOARDINGS_QUEUE]: () => queue.onboarding(),
  [EMAILS_QUEUE]: () => queue.email(),
  [NOTIFICATIONS_QUEUE]: () => queue.notification(),
  [WORKFLOWS_QUEUE]: () => queue.workflow(),
  [WORKFLOW_SCHEDULES_QUEUE]: () => queue.workflowSchedules(),
  [KNOWLEDGE_INGESTION_QUEUE]: () => queue.knowledgeIngestion(),
  [KNOWLEDGE_INDEX_SWITCH_QUEUE]: () => queue.knowledgeIndexSwitch(),
  [AGENT_IMAGE_QUEUE]: () => queue.agentImage(),
  [GEN_VIDEOS_QUEUE]: () => queue.genVideo(),
  [GEN_IMAGES_QUEUE]: () => queue.genImages(),
  [EMAIL_SYNC_QUEUE]: () => queue.emailSync(),
  [EMAIL_CLASSIFY_QUEUE]: () => queue.emailClassify(),
  [EMAIL_DRAFT_QUEUE]: () => queue.emailDraft(),
  [PURGE_QUEUE]: () => queue.purge(),
  [VISIBLE_WATERMARK_QUEUE]: () => queue.visibleWatermark(),
  [MEDIA_TEXT_EXTRACTION_QUEUE]: () => queue.mediaTextExtraction(),
  [TASK_RUNS_QUEUE]: () => queue.taskRun(),
};

export interface RelayResult {
  sentCount: number;
  failedCount: number;
}

export interface OutboxRelayOptions {
  /** Tests pass fake queues here. */
  getQueue: (name: QueueName) => OutboxQueue;
}

interface QueueJob {
  name: string;
  data: unknown;
  opts: JobsOptions;
}

function isQueueName(name: string): name is QueueName {
  return QUEUE_NAMES.some((known) => known === name);
}

/** The job's own id wins. Else the row id, so a second send of one row is ignored. */
function toQueueJob(row: JobOutboxRow): QueueJob {
  // `toOutboxJob` wrote these opts from a `JobsOptions` value.
  const opts: JobsOptions = row.opts;
  return {
    name: row.jobName,
    data: row.data,
    opts: { ...opts, jobId: opts.jobId ?? `outbox-${row.id}` },
  };
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** One bulk add per queue. A failed bulk add falls back to one add per row, so one bad row fails alone. */
async function sendQueueRows(
  rows: JobOutboxRow[],
  target: OutboxQueue,
): Promise<JobOutboxSendResult> {
  const { error: bulkError } = await tryCatch(() => target.addBulk(rows.map(toQueueJob)));
  if (bulkError === null) return { sentIds: rows.map((row) => row.id), failures: [] };

  const sentIds: string[] = [];
  const failures: JobOutboxSendResult['failures'] = [];
  for (const row of rows) {
    const job = toQueueJob(row);
    const { error } = await tryCatch(() => target.add(job.name, job.data, job.opts));
    if (error === null) sentIds.push(row.id);
    else failures.push({ id: row.id, error: errorText(error) });
  }
  return { sentIds, failures };
}

async function warnWhenBacklogged(): Promise<void> {
  const oldest = await getOldestPendingJobOutboxCreatedAt({ maxAttempts: MAX_ATTEMPTS });
  if (oldest && Date.now() - oldest.getTime() > STALE_AFTER_MS) {
    logger.warn(`The oldest unsent job outbox row is from ${oldest.toISOString()}`);
  }
}

/** Builds the relay over the queues `getQueue` hands out. */
export function createOutboxRelay({ getQueue }: OutboxRelayOptions) {
  async function sendRows(rows: JobOutboxRow[]): Promise<JobOutboxSendResult> {
    const rowsByQueue = new Map<string, JobOutboxRow[]>();
    for (const row of rows) {
      rowsByQueue.set(row.queue, [...(rowsByQueue.get(row.queue) ?? []), row]);
    }

    const sent: JobOutboxSendResult = { sentIds: [], failures: [] };
    for (const [queueName, queueRows] of rowsByQueue) {
      if (!isQueueName(queueName)) {
        sent.failures.push(
          ...queueRows.map((row) => ({ id: row.id, error: `Unknown queue ${queueName}` })),
        );
        continue;
      }
      const result = await sendQueueRows(queueRows, getQueue(queueName));
      sent.sentIds.push(...result.sentIds);
      sent.failures.push(...result.failures);
    }
    return sent;
  }

  /**
   * Sends due outbox rows to their queues. Never throws: a failure is logged and the rows stay for
   * the next run. Delivery is at least once.
   */
  async function relayOutbox(): Promise<RelayResult> {
    const { error, data } = await tryCatch(async () => {
      let sentCount = 0;
      let failedCount = 0;
      for (let batch = 0; batch < MAX_BATCHES_PER_RELAY; batch += 1) {
        const result = await relayJobOutboxBatch({
          limit: BATCH_SIZE,
          maxAttempts: MAX_ATTEMPTS,
          send: sendRows,
        });
        sentCount += result.sentCount;
        failedCount += result.failedCount;
        for (const row of result.deadRows) {
          logger.error(
            `Job outbox row ${row.id} (${row.queue}/${row.jobName}) is dead after ${MAX_ATTEMPTS} attempts`,
          );
        }
        if (result.claimedCount < BATCH_SIZE) break;
      }
      await warnWhenBacklogged();
      return { sentCount, failedCount };
    });

    if (error !== null || data === null) {
      logger.error('Failed to relay the job outbox', error);
      return { sentCount: 0, failedCount: 0 };
    }
    return data;
  }

  return { relayOutbox };
}

export const { relayOutbox } = createOutboxRelay({ getQueue: (name) => OUTBOX_QUEUES[name]() });

/** Deletes rows sent over seven days ago, in batches. Returns how many went. */
export async function cleanupJobOutbox(): Promise<number> {
  const before = new Date(Date.now() - SENT_ROW_RETENTION_MS);
  let deletedCount = 0;
  while (true) {
    const batchCount = await deleteSentJobOutboxRows({ before, limit: CLEANUP_BATCH_SIZE });
    deletedCount += batchCount;
    if (batchCount < CLEANUP_BATCH_SIZE) return deletedCount;
  }
}
