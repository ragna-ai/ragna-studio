import { z } from 'zod';

type Translate = (
  key: string,
  named: Record<string, number | bigint>,
) => string;

/** Shared name schemas carry no messages, so forms translate their issues by code. */
export function translatedNameSchema(
  nameSchema: z.ZodType<string, string>,
  t: Translate,
) {
  return z.string().superRefine((name, context) => {
    const result = nameSchema.safeParse(name);
    if (result.success) return;

    for (const issue of result.error.issues) {
      const message =
        issue.code === 'too_big'
          ? t('common.maxLength', { max: issue.maximum })
          : t('common.nameRequired', {});
      context.addIssue({ code: 'custom', message });
    }
  });
}
