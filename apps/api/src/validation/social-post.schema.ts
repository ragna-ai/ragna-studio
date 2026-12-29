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

/**
 * New drafts may start empty: the user fills in content on the upsert page.
 * Publish rejects empty content instead. workspaceId comes from the path,
 * not the body.
 */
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

// LinkedIn's own altText limit: max 4086 characters, recommended under 120.
const altTextSchema = z.string().max(SOCIAL_POST_ALT_TEXT_MAX_LENGTH);

export const validUpdateSocialPostMediaBody = myzValidator(
  'json',
  z.object({
    altText: altTextSchema,
  }),
);

/** Multipart upload: the `file` field is checked by the controller. */
export const validUploadSocialPostMediaForm = myzValidator(
  'form',
  z.object({
    altText: altTextSchema.optional(),
  }),
);
