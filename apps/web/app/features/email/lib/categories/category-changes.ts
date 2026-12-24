import type { EmailCategory } from '~/features/email/types';

/** The fields that save at once and show before the server answered. */
export type EmailCategoryChanges = Partial<
  Pick<EmailCategory, 'name' | 'color' | 'autoDraft'>
>;

/**
 * Takes back a refused change. A field that a later change has set again in the
 * meantime stays as it is.
 */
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
