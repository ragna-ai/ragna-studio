import { logger } from '@repo/logger';
import type { ProcessorJob, ProcessorSuccess, QueueWorker } from '@repo/queue';
import { createWorker, EMAIL_SYNC_JOB, EMAIL_SYNC_QUEUE, emailSyncJobSchema } from '@repo/queue';
import { syncEmailAccount } from '../mail/email-sync.service';

// The seed import is slow, so the lock exceeds BullMQ's 30s default.
const LOCK_DURATION_MS = 10 * 60 * 1000;

export function registerEmailSyncJobProcessor(): QueueWorker {
  const emailSyncWorker = createWorker({
    name: EMAIL_SYNC_QUEUE,
    processor: processEmailSyncJob,
    opts: {
      // Each account is serialized by its jobId.
      concurrency: 5,
      lockDuration: LOCK_DURATION_MS,
    },
  });

  emailSyncWorker.on('ready', () => {
    logger.info('Email-sync processor is ready and listening for jobs');
  });

  return emailSyncWorker;
}

export async function processEmailSyncJob(job: ProcessorJob): Promise<ProcessorSuccess> {
  logger.info(`Processing email-sync jobId: ${job.id} name: ${job.name}`);

  switch (job.name) {
    case EMAIL_SYNC_JOB: {
      const { accountId } = emailSyncJobSchema.parse(job.data);
      await syncEmailAccount(accountId);
      break;
    }
    default: {
      throw new Error(`Unknown email-sync job: ${job.name}`);
    }
  }

  logger.info(`Completed email-sync jobId: ${job.id} name: ${job.name}`);
  return { success: true };
}
