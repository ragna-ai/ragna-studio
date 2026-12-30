import { runGenImages } from '@repo/ai';
import { logger } from '@repo/logger';
import type { ProcessorJob, ProcessorSuccess, QueueWorker } from '@repo/queue';
import { createWorker, GEN_IMAGES_JOB, GEN_IMAGES_QUEUE, genImagesJobSchema } from '@repo/queue';
import { tryCatch } from '@repo/utils';
import { notifyImageGenerationBestEffort } from '../services/generation-notifications';

// Above a slow batch's ceiling.
const LOCK_DURATION_MS = 5 * 60 * 1000;

export function registerGenImagesJobProcessor(): QueueWorker {
  const genImagesWorker = createWorker({
    name: GEN_IMAGES_QUEUE,
    processor: processGenImagesJob,
    opts: {
      // Low concurrency on provider calls.
      concurrency: 2,
      lockDuration: LOCK_DURATION_MS,
    },
  });

  genImagesWorker.on('ready', () => {
    logger.info('Gen-images processor is ready and listening for jobs');
  });

  return genImagesWorker;
}

export async function processGenImagesJob(job: ProcessorJob): Promise<ProcessorSuccess> {
  logger.info(`Processing gen-images jobId: ${job.id} name: ${job.name}`);

  switch (job.name) {
    case GEN_IMAGES_JOB: {
      const { genImageIds } = genImagesJobSchema.parse(job.data);
      await processGenImages(genImageIds);
      break;
    }
    default: {
      throw new Error(`Unknown gen-images job: ${job.name}`);
    }
  }

  logger.info(`Completed gen-images jobId: ${job.id} name: ${job.name}`);
  return { success: true };
}

// No retries: a re-render would double the cost.
async function processGenImages(genImageIds: string[]): Promise<void> {
  const { error, data: result } = await tryCatch(() => runGenImages({ genImageIds }));

  if (error !== null) {
    await notifyImageGenerationBestEffort({ genImageIds, type: 'image_generation_failed' });
    throw error;
  }

  if (result?.outcome === 'completed') {
    await notifyImageGenerationBestEffort({ genImageIds, type: 'image_generation_succeeded' });
  }
}
