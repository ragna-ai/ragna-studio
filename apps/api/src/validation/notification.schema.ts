import * as z from 'zod';
import { primaryIdSchema } from '@repo/utils';
import { myzValidator } from '../utils/validator-wrapper';

export const validNotificationIdParam = myzValidator(
  'param',
  z.object({
    id: primaryIdSchema,
  }),
);
