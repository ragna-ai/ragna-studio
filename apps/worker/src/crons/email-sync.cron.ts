import { listEmailAccountsDueForSync } from '@repo/database';
import { logger } from '@repo/logger';
import { EMAIL_SYNC_JOB, emailSyncJobSchema, queue } from '@repo/queue';

/** accountId is the jobId, so a running sync gets no second job stacked behind it. */
export async function emailSyncCronProcessor(): Promise<void> {
  const accounts = await listEmailAccountsDueForSync();

  for (const account of accounts) {
    await queue
      .emailSync()
      .add(EMAIL_SYNC_JOB, emailSyncJobSchema.parse({ accountId: account.id }), {
        jobId: account.id,
      });
  }

  logger.debug(`Email sync cron fanned out ${accounts.length} account sync job(s)`);
}
