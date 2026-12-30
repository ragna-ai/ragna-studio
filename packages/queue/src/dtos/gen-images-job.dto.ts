import { z } from 'zod';
import { primaryIdSchema } from '@repo/utils';

/** Only ids: the pending rows hold the typed fields, so they don't round-trip through Redis. */
export const genImagesJobSchema = z.object({
  genImageIds: z.array(primaryIdSchema),
});

export type GenImagesJobData = z.infer<typeof genImagesJobSchema>;

export const GEN_IMAGES_JOB = 'gen-images-job';
