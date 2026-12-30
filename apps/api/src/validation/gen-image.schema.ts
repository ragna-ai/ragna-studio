import { generateImagesSchema } from '@repo/ai';
import * as z from 'zod';
import { primaryIdSchema } from '@repo/utils';
import { myzValidator } from '../utils/validator-wrapper';
import { paginationSchema } from './pagination.schema';

export const validGenImageListQuery = myzValidator('query', paginationSchema);

export const validGenImageIdParam = myzValidator(
  'param',
  z.object({ genImageId: primaryIdSchema }),
);

// A discriminated union is fine for HTTP; the flat-object rule only applies to AI tool schemas.
const genImageReferenceSchema = z.discriminatedUnion('origin', [
  z.object({ origin: z.literal('genImage'), genImageId: primaryIdSchema }),
  z.object({ origin: z.literal('upload'), mediaId: primaryIdSchema }),
]);

/** The HTTP body takes a single aiModelId and unresolved references; the service resolves them. */
export const validGenerateImagesBody = myzValidator(
  'json',
  generateImagesSchema.omit({ provider: true, model: true, referenceImages: true }).extend({
    aiModelId: primaryIdSchema,
    referenceImages: z.array(genImageReferenceSchema).max(4).optional(),
  }),
);
