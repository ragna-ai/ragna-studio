import type { EmailThreadListFilters } from '~/features/email/types';

/** The filters that narrow whichever folder, category or label is open. */
export type EmailQuickFilters = Pick<
  EmailThreadListFilters,
  'unreadOnly' | 'starredOnly' | 'dateFrom' | 'dateTo'
>;

export const NO_QUICK_FILTERS: EmailQuickFilters = {
  unreadOnly: false,
  starredOnly: false,
  dateFrom: null,
  dateTo: null,
};

export function hasQuickFilters(filters: EmailQuickFilters): boolean {
  return (
    filters.unreadOnly ||
    filters.starredOnly ||
    filters.dateFrom !== null ||
    filters.dateTo !== null
  );
}
