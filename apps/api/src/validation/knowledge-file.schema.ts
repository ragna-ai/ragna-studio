import * as z from 'zod';
import { primaryIdSchema } from '@repo/utils';
import { myzValidator } from '../utils/validator-wrapper';

export const validKnowledgeFileParams = myzValidator(
  'param',
  z.object({
    agentId: primaryIdSchema,
    documentId: primaryIdSchema,
  }),
);

export const validRenameKnowledgeFileBody = myzValidator(
  'json',
  z.object({
    name: z.string().trim().min(1).max(255),
  }),
);
