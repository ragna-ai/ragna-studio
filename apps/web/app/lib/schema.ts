import { z } from 'zod';

export const primaryIdSchema = z.uuidv7();

export function hasValidSchema(schema: z.ZodTypeAny, params: unknown) {
  const res = schema.safeParse(params);
  return res.success;
}
