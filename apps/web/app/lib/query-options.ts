import type { UseQueryOptions } from '@tanstack/vue-query';

/** Options a caller may override on a composable that wraps `useQuery<Data>`. */
export type QueryOptionOverrides<Data> = Partial<UseQueryOptions<Data>>;
