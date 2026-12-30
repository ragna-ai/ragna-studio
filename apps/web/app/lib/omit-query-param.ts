import type { LocationQuery } from 'vue-router';

export function omitQueryParam(
  query: LocationQuery,
  key: string,
): LocationQuery {
  return Object.fromEntries(
    Object.entries(query).filter(([queryKey]) => queryKey !== key),
  );
}
