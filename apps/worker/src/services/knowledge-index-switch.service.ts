import { config } from '@repo/config';
import {
  getConfiguredIndexVersionId,
  isKnowledgeIndexSwitchNeeded,
} from '@repo/knowledge/engine/ragna';
import { logger } from '@repo/logger';
import { buildSwitchKnowledgeIndexJob, queue } from '@repo/queue';
import { tryCatch } from '@repo/utils';

/**
 * Queues the one-time index switch when the configured index version isn't the active one.
 * Returns after queueing: the run itself happens in the worker. Never throws, a failed check
 * only delays the switch to the next start.
 */
export async function enqueueKnowledgeIndexSwitchIfNeeded(): Promise<boolean> {
  if (config.knowledgeEngine !== 'ragna') return false;

  const { error, data: isNeeded } = await tryCatch(() => isKnowledgeIndexSwitchNeeded());
  if (error !== null) {
    logger.error('Failed to check whether a knowledge index switch is needed', error);
    return false;
  }
  if (!isNeeded) return false;

  const job = buildSwitchKnowledgeIndexJob(getConfiguredIndexVersionId());
  const { error: enqueueError } = await tryCatch(() =>
    queue.knowledgeIndexSwitch().add(job.name, job.data, job.opts),
  );
  if (enqueueError !== null) {
    logger.error('Failed to enqueue the knowledge index switch', enqueueError);
    return false;
  }
  logger.info(`Knowledge index switch to ${job.data.indexVersionId} queued`);
  return true;
}
