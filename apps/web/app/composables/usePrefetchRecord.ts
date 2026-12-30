import { noop } from '@vueuse/core';
import { useQueryClient } from '@tanstack/vue-query';
import type { UseQueryOptions } from '@tanstack/vue-query';
import { hasPendingAutosave } from '~/composables/autosave/autosave-queue';

/**
 * Returns a function that warms the cache with a record's detail query. It
 * never retries or reports errors, and skips a record whose save is still
 * running, because a read taken now would cache old content as fresh.
 */
export function usePrefetchRecord() {
  const queryClient = useQueryClient();
  return <TData>(recordId: string, options: UseQueryOptions<TData>) => {
    if (hasPendingAutosave(queryClient, recordId)) return;
    void queryClient.query({ ...options, retry: false }).catch(noop);
  };
}
