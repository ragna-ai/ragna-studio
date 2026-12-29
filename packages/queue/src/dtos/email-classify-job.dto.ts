import { z } from 'zod';
import { primaryIdSchema } from '@repo/utils';

/**
 * Enqueued by email-sync for every new message:
 * fetches the body, persists it, classifies with the account's
 * category set, and enqueues email-draft when auto-draft applies.
 */
export const emailClassifyJobSchema = z.object({
  accountId: primaryIdSchema,
  messageId: primaryIdSchema,
});

export type EmailClassifyJobData = z.infer<typeof emailClassifyJobSchema>;

export const EMAIL_CLASSIFY_JOB = 'email-classify-job';
