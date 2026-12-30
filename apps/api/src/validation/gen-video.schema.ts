import { videoProviderIdSchema } from '@repo/ai-core';
import { generateVideoSchema } from '@repo/ai';
import * as z from 'zod';
import { primaryIdSchema } from '@repo/utils';
import { myzValidator } from '../utils/validator-wrapper';
import { paginationSchema } from './pagination.schema';

export const validGenVideoListQuery = myzValidator('query', paginationSchema);

export const validGenVideoIdParam = myzValidator(
  'param',
  z.object({ genVideoId: primaryIdSchema }),
);

// A discriminated union is fine for HTTP; the flat-object rule only applies to AI tool schemas.
const genVideoFrameSchema = z.discriminatedUnion('origin', [
  z.object({ origin: z.literal('genImage'), genImageId: primaryIdSchema }),
  z.object({ origin: z.literal('upload'), mediaId: primaryIdSchema }),
]);

// Veo only does 1080p at 16:9, BFL at any ratio. No provider means Veo, so reject here rather than downgrade silently.
function isValidAspectResolutionCombo(data: {
  provider?: string;
  aspectRatio?: string;
  resolution?: string;
}) {
  const isVertex =
    data.provider === undefined || data.provider === videoProviderIdSchema.enum['google-vertex'];
  return !(isVertex && data.aspectRatio === '9:16' && data.resolution === '1080p');
}

export const validGenerateVideoBody = myzValidator(
  'json',
  generateVideoSchema
    .extend({ frame: genVideoFrameSchema.optional() })
    .refine(isValidAspectResolutionCombo, {
      message: '1080p is only available for 16:9 videos on the Veo (google-vertex) provider',
      path: ['resolution'],
    }),
);
