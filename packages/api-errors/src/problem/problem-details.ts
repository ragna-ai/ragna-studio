import * as z from 'zod';
import { ABOUT_BLANK } from './problem-type';

export const problemErrorSchema = z.object({
  rule: z.string(),
  pointer: z.string().optional(),
  detail: z.string().optional(),
});

export type ProblemError = z.infer<typeof problemErrorSchema>;

/** The stored text that rejected a save, sent as `current` on `edit-conflict`. */
export const editConflictSchema = z.object({
  field: z.enum(['content', 'title', 'description']),
  text: z.string(),
  version: z.int().positive(),
  isReplaceable: z.boolean(),
});

export type EditConflictCurrent = z.infer<typeof editConflictSchema>;

/** Unknown extension members are stripped on parse, as clients must ignore them. */
export const problemDetailsSchema = z.object({
  type: z.union([z.literal(ABOUT_BLANK), z.url()]),
  title: z.string(),
  status: z.int(),
  detail: z.string().optional(),
  errors: z.array(problemErrorSchema).optional(),
  draft: z.unknown().optional(),
  current: editConflictSchema.optional(),
});

export type ProblemDetails = z.infer<typeof problemDetailsSchema>;
