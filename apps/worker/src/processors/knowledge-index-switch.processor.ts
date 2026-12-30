import { runKnowledgeIndexSwitch } from '@repo/knowledge/engine/ragna';
import type { KnowledgeIndexSwitchOptions } from '@repo/knowledge/engine/ragna';
import { logger } from '@repo/logger';
import type { ProcessorJob, ProcessorSuccess, QueueWorker } from '@repo/queue';
import {
  createWorker,
  KNOWLEDGE_INDEX_SWITCH_QUEUE,
  SWITCH_KNOWLEDGE_INDEX_ATTEMPTS,
  SWITCH_KNOWLEDGE_INDEX_JOB,
  switchKnowledgeIndexJobSchema,
} from '@repo/queue';

/** Throws while the switch is incomplete, so BullMQ retries it with backoff. */
export async function processKnowledgeIndexSwitchJob(
  job: ProcessorJob,
  options?: KnowledgeIndexSwitchOptions,
  signal?: AbortSignal,
): Promise<ProcessorSuccess> {
  logger.info(`Processing knowledge index switch jobId: ${job.id} name: ${job.name}`);

  switch (job.name) {
    case SWITCH_KNOWLEDGE_INDEX_JOB: {
      switchKnowledgeIndexJobSchema.parse(job.data);
      const result = await runKnowledgeIndexSwitch({ signal, ...options });
      if (result.outcome === 'incomplete') {
        const attempts = job.opts.attempts ?? SWITCH_KNOWLEDGE_INDEX_ATTEMPTS;
        const message = `Knowledge index switch incomplete: ${result.missingFileCount} ready file(s) missing, ${result.inFlightFileCount} in flight`;
        if (job.attemptsMade + 1 >= attempts) {
          logger.error(`${message}. Attempts used up, the next worker start resumes it`);
        }
        throw new Error(message);
      }
      break;
    }
    default: {
      throw new Error(`Unknown knowledge index switch job: ${job.name}`);
    }
  }

  logger.info(`Completed knowledge index switch jobId: ${job.id}`);
  return { success: true };
}

export function registerKnowledgeIndexSwitchJobProcessor(): QueueWorker {
  const knowledgeIndexSwitchWorker = createWorker({
    name: KNOWLEDGE_INDEX_SWITCH_QUEUE,
    opts: { concurrency: 1 },
    processor: (job, _token, signal) => processKnowledgeIndexSwitchJob(job, undefined, signal),
  });

  knowledgeIndexSwitchWorker.on('ready', () => {
    logger.info('Knowledge index switch processor is ready and listening for jobs');
  });

  return knowledgeIndexSwitchWorker;
}
