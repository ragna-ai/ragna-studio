import * as z from 'zod';
import { primaryIdSchema } from '@repo/utils';
import { myzValidator } from '../utils/validator-wrapper';

export const validMemberIdParam = myzValidator('param', z.object({ memberId: primaryIdSchema }));

export const validTransferOwnershipBody = myzValidator(
  'json',
  z.object({ memberId: primaryIdSchema }),
);
