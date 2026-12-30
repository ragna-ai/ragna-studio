import { logger } from '@repo/logger';
import { sweepUnreferencedMedia } from '@repo/media';

const UNREFERENCED_AGE_HOURS = 24;

/** Only rows unreferenced for 24h, so an in-flight upload isn't swept. */
export async function mediaSweepProcessor() {
  const { candidateCount } = await sweepUnreferencedMedia({
    olderThanHours: UNREFERENCED_AGE_HOURS,
  });

  if (candidateCount === 0) {
    return;
  }

  logger.debug(`Media sweep cron processed ${candidateCount} unreferenced media candidate(s)`);
}
