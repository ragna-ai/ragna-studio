import * as z from 'zod';
import { primaryIdSchema } from '@repo/utils';
import { SOCIAL_POST_ALT_TEXT_MAX_LENGTH } from '@repo/utils/field-schemas';
import { myzValidator } from '../utils/validator-wrapper';
import { expectedTextVersionSchema } from './text-version.schema';

export const validSocialPostIdParam = myzValidator(
  'param',
  z.object({
    socialPostId: primaryIdSchema,
  }),
);

/** May start empty; publish rejects empty content. */
export const validCreateSocialPostBody = myzValidator(
  'json',
  z.object({
    content: z.string().max(3000),
  }),
);

export const validUpdateSocialPostBody = myzValidator(
  'json',
  z.object({
    content: z.string().min(1).max(3000),
    expectedContentVersion: expectedTextVersionSchema,
  }),
);

export const validSocialPostMediaParams = myzValidator(
  'param',
  z.object({
    socialPostId: primaryIdSchema,
    mediaId: primaryIdSchema,
  }),
);

// LinkedIn's limit; under 120 is recommended.
const altTextSchema = z.string().max(SOCIAL_POST_ALT_TEXT_MAX_LENGTH);

export const validUpdateSocialPostMediaBody = myzValidator(
  'json',
  z.object({
    altText: altTextSchema,
  }),
);

/** The controller checks the `file` field. */
export const validUploadSocialPostMediaForm = myzValidator(
  'form',
  z.object({
    altText: altTextSchema.optional(),
  }),
);
