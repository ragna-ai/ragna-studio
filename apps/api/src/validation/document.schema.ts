import * as z from 'zod';
import { primaryIdSchema } from '@repo/utils';
import { myzValidator } from '../utils/validator-wrapper';

export const validDocumentIdParam = myzValidator(
  'param',
  z.object({
    documentId: primaryIdSchema,
  }),
);

export const ROOT_FOLDER_FILTER = 'root';

export const validDocumentListQuery = myzValidator(
  'query',
  z.object({
    folderId: z.union([z.literal(ROOT_FOLDER_FILTER), primaryIdSchema]).optional(),
  }),
);

export const validCreateDocumentBody = myzValidator(
  'json',
  z.object({
    title: z.string().min(1).max(255),
    content: z.string().max(1_000_000).optional(),
    folderId: primaryIdSchema.nullish(),
  }),
);

export const validUpdateDocumentBody = myzValidator(
  'json',
  z.object({
    title: z.string().min(1).max(255).optional(),
    content: z.string().max(1_000_000).optional(),
    folderId: primaryIdSchema.nullish(),
  }),
);

export const validDocumentExportQuery = myzValidator(
  'query',
  z.object({
    format: z.enum(['md', 'txt', 'pdf', 'docx']),
  }),
);
