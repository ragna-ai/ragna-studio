import type { EmailCategory } from '~/features/email/types';

export type EmailCategoryChanges = Partial<
  Pick<EmailCategory, 'name' | 'color' | 'autoDraft'>
>;

/** A field that a later change has set again stays as it is. */
export function revertCategoryChanges(
  current: EmailCategory,
  changes: EmailCategoryChanges,
  previous: EmailCategory,
): EmailCategory {
  const isStillSet = (field: keyof EmailCategoryChanges) =>
    changes[field] !== undefined && current[field] === changes[field];
  return {
    ...current,
    name: isStillSet('name') ? previous.name : current.name,
    color: isStillSet('color') ? previous.color : current.color,
    autoDraft: isStillSet('autoDraft') ? previous.autoDraft : current.autoDraft,
  };
}
