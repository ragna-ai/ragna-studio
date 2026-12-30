import * as z from 'zod';

/** OpenAI strict schemas require every key, so omission is null. Some models send '' anyway. */
export function optionalNonEmptyString() {
  return z
    .string()
    .nullish()
    .transform((value) => value || undefined);
}
