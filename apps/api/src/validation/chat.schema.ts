import * as z from 'zod';
import { primaryIdSchema } from '@repo/utils';
import { myzValidator } from '../utils/validator-wrapper';

export const validChatIdParam = myzValidator(
  'param',
  z.object({
    chatId: primaryIdSchema,
  }),
);

export const validChatAttachmentParams = myzValidator(
  'param',
  z.object({
    chatId: primaryIdSchema,
    attachmentId: primaryIdSchema,
  }),
);

/** workspaceId comes from the guarded path, never the body. */
export const validCreateChatBody = myzValidator(
  'json',
  z.object({
    agentId: primaryIdSchema,
  }),
);

export const validUpdateChatTitleBody = myzValidator(
  'json',
  z.object({
    title: z.string().trim().min(1).max(255),
  }),
);

export const validBranchChatBody = myzValidator(
  'json',
  z.object({
    messageId: primaryIdSchema,
  }),
);

/** `q` needs 3 chars: pg_trgm indexes trigrams. */
export const validChatSearchQuery = myzValidator(
  'query',
  z.object({
    q: z.string().trim().min(3),
    page: z.coerce.number().int().min(1).optional().default(1),
    limit: z.coerce.number().int().min(1).max(100).optional().default(20),
    snippetsPerChat: z.coerce.number().int().min(1).max(20).optional().default(3),
    // Not z.coerce.boolean(): `Boolean("false")` is true.
    caseSensitive: z.stringbool().default(false),
  }),
);
