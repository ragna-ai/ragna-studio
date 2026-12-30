import { runGenVideo } from '@repo/ai';
import { logger } from '@repo/logger';
import type { ProcessorJob, ProcessorSuccess, QueueWorker } from '@repo/queue';
import { createWorker, GEN_VIDEO_JOB, GEN_VIDEOS_QUEUE, genVideoJobSchema } from '@repo/queue';
import { tryCatch } from '@repo/utils';
import { notifyVideoGenerationBestEffort } from '../services/generation-notifications';

// Renders take minutes; the 30s default lock would let BullMQ reclaim them.
const LOCK_DURATION_MS = 10 * 60 * 1000;

export function registerGenVideoJobProcessor(): QueueWorker {
  const genVideoWorker = createWorker({
    name: GEN_VIDEOS_QUEUE,
    processor: processGenVideoJob,
    opts: {
      // Veo renders are slow and expensive.
      concurrency: 2,
      lockDuration: LOCK_DURATION_MS,
    },
  });

  genVideoWorker.on('ready', () => {
    logger.info('Gen-video processor is ready and listening for jobs');
  });

  return genVideoWorker;
}

export async function processGenVideoJob(job: ProcessorJob): Promise<ProcessorSuccess> {
  logger.info(`Processing gen-video jobId: ${job.id} name: ${job.name}`);

  switch (job.name) {
    case GEN_VIDEO_JOB: {
      const { genVideoId } = genVideoJobSchema.parse(job.data);
      await processGenVideo(genVideoId);
      break;
    }
    default: {
      throw new Error(`Unknown gen-video job: ${job.name}`);
    }
  }

  logger.info(`Completed gen-video jobId: ${job.id} name: ${job.name}`);
  return { success: true };
}

// No retries: a re-render would double the cost.
async function processGenVideo(genVideoId: string): Promise<void> {
  const { error, data: result } = await tryCatch(() => runGenVideo({ genVideoId }));

  if (error !== null) {
    await notifyVideoGenerationBestEffort({ genVideoId, type: 'video_generation_failed' });
    throw error;
  }

  if (result?.outcome === 'completed') {
    await notifyVideoGenerationBestEffort({ genVideoId, type: 'video_generation_succeeded' });
  }
}
