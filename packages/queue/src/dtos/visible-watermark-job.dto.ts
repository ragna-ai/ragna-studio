import { z } from 'zod';
import { primaryIdSchema } from '@repo/utils';

const watermarkImageOutputSchema = z.object({
  genImageId: primaryIdSchema,
  storageKey: z.string().min(1),
  mimeType: z.string().min(1),
  size: z.number().int().positive(),
});

export const visibleWatermarkJobSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('image'),
    genImageIds: z.array(primaryIdSchema),
    outputs: z.array(watermarkImageOutputSchema),
  }),
  z.object({
    kind: z.literal('video'),
    genVideoId: primaryIdSchema,
    storageKey: z.string().min(1),
    mimeType: z.string().min(1),
    size: z.number().int().positive(),
    draftCacheKey: z.string().nullable(),
  }),
]);

export type VisibleWatermarkJobData = z.infer<typeof visibleWatermarkJobSchema>;
export type VisibleWatermarkImageOutput = z.infer<typeof watermarkImageOutputSchema>;

export const APPLY_VISIBLE_WATERMARK_JOB = 'apply-visible-watermark';
