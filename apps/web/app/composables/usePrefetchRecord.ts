import { noop } from '@vueuse/core';
import { useQueryClient, type UseQueryOptions } from '@tanstack/vue-query';
import { hasPendingAutosave } from '~/composables/autosave/autosave-queue';

/** Skips a record whose save is running, or old content would be cached as fresh. */
export function usePrefetchRecord() {
  const queryClient = useQueryClient();
  return <TData>(recordId: string, options: UseQueryOptions<TData>) => {
    if (hasPendingAutosave(queryClient, recordId)) return;
    void queryClient.query({ ...options, retry: false }).catch(noop);
  };
}
