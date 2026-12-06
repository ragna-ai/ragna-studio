import { z } from 'zod';
import { primaryIdSchema } from '@repo/utils';

export const taskRunJobSchema = z.object({
  taskRunId: primaryIdSchema,
});

export type TaskRunJobData = z.infer<typeof taskRunJobSchema>;

export const RUN_TASK_JOB = 'run-task-job';
