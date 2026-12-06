import { z } from 'zod';
import { primaryIdSchema } from '@repo/utils';

export const onboardUserJobSchema = z.object({
  userId: primaryIdSchema,
});

export type OnboardUserJobData = z.infer<typeof onboardUserJobSchema>;

export const ONBOARD_USER_JOB = 'onboard-user-job';
