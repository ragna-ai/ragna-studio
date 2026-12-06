import * as z from 'zod';
import { primaryIdSchema } from '@repo/utils';
import { myzValidator } from '../utils/validator-wrapper';

export const validFolderIdParam = myzValidator(
  'param',
  z.object({
    folderId: primaryIdSchema,
  }),
);

const folderNameBodySchema = z.object({
  name: z.string().min(1).max(255),
});

export const validCreateFolderBody = myzValidator('json', folderNameBodySchema);

export const validRenameFolderBody = myzValidator('json', folderNameBodySchema);
