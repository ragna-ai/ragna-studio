import { z } from 'zod';

/** A `limit` outside this list renders the select blank. */
const PAGE_SIZE_OPTIONS = [10, 25, 50, 100] as const;

/** `.catch()` on every field, so this never throws. */
export const chatSearchQuerySchema = z.object({
  q: z.string().trim().catch(''),
  page: z.coerce.number().int().min(1).catch(1),
  limit: z.coerce
    .number()
    .refine((value) =>
      PAGE_SIZE_OPTIONS.includes(value as (typeof PAGE_SIZE_OPTIONS)[number]),
    )
    .catch(10),
});

export type ChatSearchQuery = z.infer<typeof chatSearchQuerySchema>;

export function parseChatSearchQuery(query: unknown): ChatSearchQuery {
  return chatSearchQuerySchema.parse(query);
}
