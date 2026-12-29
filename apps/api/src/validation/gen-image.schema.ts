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

// Same ownership split as gen_images.referenceImages:
// a 'genImage' reference points at another workspace image the
// caller doesn't own (resolved to a storage key in the service); an
// 'upload' reference names a workspace media row by id, produced by the
// reference-upload endpoint (the client never sends a storage key).
// A discriminated union is fine for HTTP validation; the
// flat-object rule only applies to AI tool schemas.
const genImageReferenceSchema = z.discriminatedUnion('origin', [
  z.object({ origin: z.literal('genImage'), genImageId: primaryIdSchema }),
  z.object({ origin: z.literal('upload'), mediaId: primaryIdSchema }),
]);

/**
 * generateImagesSchema (@repo/ai) is the service-level shape: it takes a
 * resolved provider + model pair and already-resolved reference storage
 * keys. The HTTP body instead carries a single aiModelId (one lookup yields
 * provider, model and capabilities together) and a reference list that still needs resolving, so both are swapped
 * out here and resolved in imagegen.service.ts.
 */
export const validGenerateImagesBody = myzValidator(
  'json',
  generateImagesSchema.omit({ provider: true, model: true, referenceImages: true }).extend({
    aiModelId: primaryIdSchema,
    referenceImages: z.array(genImageReferenceSchema).max(4).optional(),
  }),
);
