import { z } from 'zod';
import { primaryIdSchema } from '@repo/utils';

/** `agentId` overrides the default agent and is omitted on the auto path. */
export const emailDraftJobSchema = z.object({
  accountId: primaryIdSchema,
  threadId: primaryIdSchema,
  replyToMessageId: primaryIdSchema,
  agentId: primaryIdSchema.optional(),
});

export type EmailDraftJobData = z.infer<typeof emailDraftJobSchema>;

export const EMAIL_DRAFT_JOB = 'email-draft-job';
