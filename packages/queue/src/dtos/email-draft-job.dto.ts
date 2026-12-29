import { z } from 'zod';
import { primaryIdSchema } from '@repo/utils';

/**
 * Enqueued by email-classify (auto-draft) or the manual "Draft with AI"
 * endpoint. `agentId` overrides the
 * account's default agent for manual triggers; omitted for the auto path.
 */
export const emailDraftJobSchema = z.object({
  accountId: primaryIdSchema,
  threadId: primaryIdSchema,
  replyToMessageId: primaryIdSchema,
  agentId: primaryIdSchema.optional(),
});

export type EmailDraftJobData = z.infer<typeof emailDraftJobSchema>;

export const EMAIL_DRAFT_JOB = 'email-draft-job';
