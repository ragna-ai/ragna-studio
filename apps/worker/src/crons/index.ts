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
    schedule: { pattern: '0 2 * * *' }, // Daily at 2 AM
  });

  addCronJob({
    name: 'stale-workflow-runs',
    processor: staleRunsProcessor,
    schedule: { pattern: '*/15 * * * *' }, // Every 15 minutes
  });

  addCronJob({
    name: 'stale-task-runs',
    processor: staleTaskRunsProcessor,
    schedule: { pattern: '*/15 * * * *' }, // Every 15 minutes
  });

  addCronJob({
    name: 'task-reminder',
    processor: taskReminderProcessor,
    schedule: { pattern: '* * * * *' }, // Every minute
  });

  addCronJob({
    name: 'media-sweep',
    processor: mediaSweepProcessor,
    schedule: { pattern: '0 * * * *' }, // Hourly
  });

  addCronJob({
    name: 'media-text-extraction-sweep',
    processor: mediaTextExtractionSweepProcessor,
    schedule: { pattern: '*/10 * * * *' }, // Every 10 minutes
  });

  addCronJob({
    name: 'email-sync',
    processor: emailSyncCronProcessor,
    schedule: { every: config.emailSyncInterval }, // Default 5 minutes
  });

  addCronJob({
    name: 'purge',
    processor: purgeProcessor,
    schedule: { pattern: '0 3 * * *' }, // Daily at 3 AM
  });

  addCronJob({
    name: 'outbox-relay',
    processor: outboxRelayProcessor,
    schedule: { every: 30_000 }, // Every 30 seconds
  });

  addCronJob({
    name: 'knowledge-reconcile',
    processor: knowledgeReconcileProcessor,
    schedule: { pattern: '0 4 * * *' }, // Daily at 4 AM
  });

  logger.info('Cron jobs registered');
}
