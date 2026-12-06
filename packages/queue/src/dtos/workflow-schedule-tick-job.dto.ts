import { z } from 'zod';
import { primaryIdSchema } from '@repo/utils';

export const workflowScheduleTickJobSchema = z.object({
  workflowId: primaryIdSchema,
});

export type WorkflowScheduleTickJobData = z.infer<typeof workflowScheduleTickJobSchema>;

export const WORKFLOW_SCHEDULE_TICK_JOB = 'workflow-schedule-tick-job';
