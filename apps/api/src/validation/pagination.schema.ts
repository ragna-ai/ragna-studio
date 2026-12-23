import { safeParseInt } from '@repo/utils';
import * as z from 'zod';
import { myzValidator } from '../utils/validator-wrapper';

const PAGE_LIMIT_MAX = 100;

export const paginationSchema = z.object({
  page: z
    .string()
    .transform((val) => safeParseInt(val) ?? 1)
    .pipe(z.number().min(1, 'Page must be greater than 0'))
    .optional()
    .default(1),
  limit: z
    .string()
    .transform((val) => safeParseInt(val) ?? 10)
    .pipe(
      z
        .number()
        .min(1, 'Limit must be greater than 0')
        .max(PAGE_LIMIT_MAX, `Limit must be at most ${PAGE_LIMIT_MAX}`),
    )
    .optional()
    .default(10),
  sort: z.enum(['asc', 'desc']).optional().default('desc'),
});

export const validPaginationQuery = myzValidator('query', paginationSchema);
