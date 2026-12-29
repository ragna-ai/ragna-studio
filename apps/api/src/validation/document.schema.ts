import * as z from 'zod';
import { primaryIdSchema } from '@repo/utils';
import { DOCUMENT_CONTENT_MAX_LENGTH } from '@repo/utils/field-schemas';
import { myzValidator } from '../utils/validator-wrapper';
import { expectedTextVersionSchema, isSentWithItsText } from './text-version.schema';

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
    content: z.string().max(DOCUMENT_CONTENT_MAX_LENGTH).optional(),
    folderId: primaryIdSchema.nullish(),
  }),
);

export const validUpdateDocumentBody = myzValidator(
  'json',
  z
    .object({
      title: z.string().min(1).max(255).optional(),
      content: z.string().max(DOCUMENT_CONTENT_MAX_LENGTH).optional(),
      folderId: primaryIdSchema.nullish(),
      expectedContentVersion: expectedTextVersionSchema,
    })
    .refine(...isSentWithItsText('content', 'expectedContentVersion')),
);

export const validDocumentExportQuery = myzValidator(
  'query',
  z.object({
    format: z.enum(['md', 'txt', 'pdf', 'docx']),
  }),
);
