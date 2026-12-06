import { z } from 'zod';
import { primaryIdSchema } from '@repo/utils';

export const genVideoJobSchema = z.object({
  genVideoId: primaryIdSchema,
});

export type GenVideoJobData = z.infer<typeof genVideoJobSchema>;

export const GEN_VIDEO_JOB = 'gen-video-job';
