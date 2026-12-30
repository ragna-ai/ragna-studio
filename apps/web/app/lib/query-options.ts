import type { UseQueryOptions } from '@tanstack/vue-query';

export type QueryOptionOverrides<Data> = Partial<UseQueryOptions<Data>>;
