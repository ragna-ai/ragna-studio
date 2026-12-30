import { config } from '@repo/config';
import { logger } from '@repo/logger';
import { addCronJob } from '@repo/queue';

import { cleanupProcessor } from './cleanup.cron';
import { emailSyncCronProcessor } from './email-sync.cron';
import { knowledgeReconcileProcessor } from './knowledge-reconcile.cron';
import { outboxRelayProcessor } from './outbox.cron';
import { mediaSweepProcessor } from './media-sweep.cron';
import { mediaTextExtractionSweepProcessor } from './media-text-extraction-sweep.cron';
import { purgeProcessor } from './purge.cron';
import { staleRunsProcessor, staleTaskRunsProcessor } from './stale-runs.cron';
import { taskReminderProcessor } from './task-reminder.cron';

export function registerCronJobs() {
  logger.info('Registering cron jobs...');

  addCronJob({
    name: 'cleanup',
    processor: cleanupProcessor,
    schedule: { pattern: '0 2 * * *' },
  });

  addCronJob({
    name: 'stale-workflow-runs',
    processor: staleRunsProcessor,
    schedule: { pattern: '*/15 * * * *' },
  });

  addCronJob({
    name: 'stale-task-runs',
    processor: staleTaskRunsProcessor,
    schedule: { pattern: '*/15 * * * *' },
  });

  addCronJob({
    name: 'task-reminder',
    processor: taskReminderProcessor,
    schedule: { pattern: '* * * * *' },
  });

  addCronJob({
    name: 'media-sweep',
    processor: mediaSweepProcessor,
    schedule: { pattern: '0 * * * *' },
  });

  addCronJob({
    name: 'media-text-extraction-sweep',
    processor: mediaTextExtractionSweepProcessor,
    schedule: { pattern: '*/10 * * * *' },
  });

  addCronJob({
    name: 'email-sync',
    processor: emailSyncCronProcessor,
    schedule: { every: config.emailSyncInterval }, // Default 5 minutes
  });

  addCronJob({
    name: 'purge',
    processor: purgeProcessor,
    schedule: { pattern: '0 3 * * *' },
  });

  addCronJob({
    name: 'outbox-relay',
    processor: outboxRelayProcessor,
    schedule: { every: 30_000 },
  });

  addCronJob({
    name: 'knowledge-reconcile',
    processor: knowledgeReconcileProcessor,
    schedule: { pattern: '0 4 * * *' },
  });

  logger.info('Cron jobs registered');
}
