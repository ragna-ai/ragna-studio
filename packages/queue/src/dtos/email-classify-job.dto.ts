import { z } from 'zod';
import { primaryIdSchema } from '@repo/utils';

/** Fetches and persists the body, classifies, and enqueues email-draft when auto-draft applies. */
export const emailClassifyJobSchema = z.object({
  accountId: primaryIdSchema,
  messageId: primaryIdSchema,
});

export type EmailClassifyJobData = z.infer<typeof emailClassifyJobSchema>;

export const EMAIL_CLASSIFY_JOB = 'email-classify-job';
