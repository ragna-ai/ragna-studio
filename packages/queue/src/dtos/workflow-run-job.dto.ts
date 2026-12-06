import { z } from 'zod';
import { primaryIdSchema } from '@repo/utils';

export const workflowRunJobSchema = z.object({
  runId: primaryIdSchema,
});

export type WorkflowRunJobData = z.infer<typeof workflowRunJobSchema>;

export const WORKFLOW_RUN_JOB = 'workflow-run-job';
