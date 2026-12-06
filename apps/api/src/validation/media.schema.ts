import * as z from 'zod';
import { primaryIdSchema } from '@repo/utils';
import { myzValidator } from '../utils/validator-wrapper';

export const validMediaIdParam = myzValidator(
  'param',
  z.object({
    mediaId: primaryIdSchema,
  }),
);
