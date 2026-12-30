import { useIsMutating, useQueryClient } from '@tanstack/vue-query';
import { computed, ref, toValue, watch } from 'vue';
import type { MaybeRefOrGetter } from 'vue';
import { autosaveMutationKey } from '~/composables/autosave/autosave-queue';
import type { AutosaveResource } from '~/composables/autosave/autosave-queue';

/**
 * True once no autosave of this resource is running, and its detail query was
 * refetched if one had been. A page shows its editor only then, so a refetch
 * can't show content older than a save that is still pending. Stays true
 * while the editor is open, even during its own saves.
 */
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
        // A follow-up save cancels the read and `refetch` still resolves. The count above lags.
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
