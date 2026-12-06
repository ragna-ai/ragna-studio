import { z } from 'zod';
import { primaryIdSchema } from '@repo/utils';

export const processAgentImageJobSchema = z.object({
  mediaId: primaryIdSchema,
});

export type ProcessAgentImageJobData = z.infer<typeof processAgentImageJobSchema>;

export const PROCESS_AGENT_IMAGE_JOB = 'process-agent-image-job';
