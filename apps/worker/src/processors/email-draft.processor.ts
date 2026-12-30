import { logger } from '@repo/logger';
import type { ProcessorJob, ProcessorSuccess, QueueWorker } from '@repo/queue';
import { createWorker, EMAIL_DRAFT_JOB, EMAIL_DRAFT_QUEUE, emailDraftJobSchema } from '@repo/queue';
import { generateEmailDraft } from '../mail/email-draft.service';

// Well past BullMQ's 30s default: an agent run is slow.
const LOCK_DURATION_MS = 10 * 60 * 1000;

export function registerEmailDraftJobProcessor(): QueueWorker {
  const emailDraftWorker = createWorker({
    name: EMAIL_DRAFT_QUEUE,
    processor: processEmailDraftJob,
    opts: {
      // Low: agent runs are expensive.
      concurrency: 3,
      lockDuration: LOCK_DURATION_MS,
    },
  });

  emailDraftWorker.on('ready', () => {
    logger.info('Email-draft processor is ready and listening for jobs');
  });

  return emailDraftWorker;
}

export async function processEmailDraftJob(job: ProcessorJob): Promise<ProcessorSuccess> {
  logger.info(`Processing email-draft jobId: ${job.id} name: ${job.name}`);

  switch (job.name) {
    case EMAIL_DRAFT_JOB: {
      const { accountId, threadId, replyToMessageId, agentId } = emailDraftJobSchema.parse(
        job.data,
      );
      await generateEmailDraft({ accountId, threadId, replyToMessageId, agentId });
      break;
    }
    default: {
      throw new Error(`Unknown email-draft job: ${job.name}`);
    }
  }

  logger.info(`Completed email-draft jobId: ${job.id} name: ${job.name}`);
  return { success: true };
}
