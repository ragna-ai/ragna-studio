import { useIsMutating, useQueryClient } from '@tanstack/vue-query';
import { computed, ref, toValue, watch } from 'vue';
import type { MaybeRefOrGetter } from 'vue';
import {
  autosaveMutationKey,
  type AutosaveResource,
} from '~/composables/autosave/autosave-queue';

/** A page shows its editor only then, so a refetch can't show content older than a pending save. */
export function useAutosaveSettled(
  resource: AutosaveResource,
  id: MaybeRefOrGetter<string>,
  refetch: () => Promise<unknown>,
) {
  const queryClient = useQueryClient();
  const idRef = computed(() => toValue(id));
  const runningSaves = useIsMutating({
    mutationKey: autosaveMutationKey(resource, idRef),
  });
  const settledId = ref<string>();
  let sawRunningSave = false;

  watch(
    [runningSaves, () => toValue(id)],
    async ([count, currentId]) => {
      if (settledId.value === currentId) {
        return;
      }
      if (count > 0) {
        sawRunningSave = true;
        return;
      }
      if (sawRunningSave) {
        sawRunningSave = false;
        await refetch();
        // A follow-up save cancels the read while `refetch` still resolves, and the count above lags.
        const mutationKey = autosaveMutationKey(resource, currentId);
        if (queryClient.isMutating({ mutationKey }) > 0) {
          sawRunningSave = true;
          return;
        }
      }
      settledId.value = currentId;
    },
    { immediate: true },
  );

  return computed(() => settledId.value === toValue(id));
}
