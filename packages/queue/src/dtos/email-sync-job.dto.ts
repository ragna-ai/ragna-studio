import { z } from 'zod';
import { primaryIdSchema } from '@repo/utils';

/**
 * Cron fans out one job per connected account.
 * The job reads the account's stored syncCursor off the DB rather
 * than carrying it in the payload, same reasoning as gen-images-job.dto.ts's
 * id-list payload.
 */
export const emailSyncJobSchema = z.object({
  accountId: primaryIdSchema,
});

export type EmailSyncJobData = z.infer<typeof emailSyncJobSchema>;

export const EMAIL_SYNC_JOB = 'email-sync-job';
