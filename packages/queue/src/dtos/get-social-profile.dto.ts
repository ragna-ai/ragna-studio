import { z } from 'zod';
import { primaryIdSchema } from '@repo/utils';

export const getSocialProfileJobSchema = z.object({
  userId: primaryIdSchema,
  platform: z.string().trim().min(1),
});

export type GetSocialProfileJobData = z.infer<typeof getSocialProfileJobSchema>;

export const GET_SOCIAL_PROFILE_JOB = 'get-social-profile-job';
