import { z } from 'zod';
import { primaryIdSchema } from '@repo/utils';

/** The job reads syncCursor from the DB rather than the payload. */
export const emailSyncJobSchema = z.object({
  accountId: primaryIdSchema,
});

export type EmailSyncJobData = z.infer<typeof emailSyncJobSchema>;

export const EMAIL_SYNC_JOB = 'email-sync-job';
