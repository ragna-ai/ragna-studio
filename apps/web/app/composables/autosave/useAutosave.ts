import { tryOnScopeDispose, useEventListener } from '@vueuse/core';
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router';
import {
  createAutosaveQueue,
  isRetryableSaveError,
  type Autosave,
  type AutosaveOptions,
} from '~/composables/autosave/autosave-queue';
import { toErrorMessage } from '~/lib/api-error';
import { toast } from '~/lib/toast';

export interface UseAutosaveOptions<T> extends AutosaveOptions<T> {
  /** Runs when the user confirms leaving and so loses this autosave's unsaved edits. */
  onLeaveWithoutSaving?: () => void;
}

interface MountedAutosave {
  autosave: Autosave;
  onLeaveWithoutSaving?: () => void;
}

/** The autosaves of the page that is open. Route leave treats them as one group. */
const mountedAutosaves = new Set<MountedAutosave>();

function needsDecisionBeforeLeaving({ autosave }: MountedAutosave): boolean {
  return (
    autosave.status.value === 'failed' || autosave.status.value === 'blocked'
  );
}

/**
 * Saves edits after a pause and at least every `maxWaitMs`, one request at a
 * time. Adds what needs a component: saving when the user leaves, the tab is
 * hidden or the component unmounts, and the one error toast.
 */
export function useAutosave<T>({
  onLeaveWithoutSaving,
  ...options
}: UseAutosaveOptions<T>): Autosave {
  const { t } = useI18n();
  const { confirm } = useConfirmDialog();
  const autosave = createAutosaveQueue({
    ...options,
    onFailed: (error) => {
      // A rejected save won't pass on a later try, so don't blame the connection.
      toast.error(
        isRetryableSaveError(error)
          ? t('common.saveStatus.failedToast')
          : toErrorMessage(error, t('common.saveStatus.rejectedToast')),
      );
      options.onFailed?.(error);
    },
  });
  const mounted: MountedAutosave = { autosave, onLeaveWithoutSaving };
  mountedAutosaves.add(mounted);

  // Never awaits the saves: a slow connection must not freeze navigation.
  // One question covers every autosave of the page.
  async function saveOrAskBeforeLeaving(): Promise<boolean> {
    const autosaves = [...mountedAutosaves];
    const stuck = autosaves.filter(needsDecisionBeforeLeaving);
    if (stuck.length > 0) {
      const leaves = await confirm({
        title: t('common.saveStatus.leaveTitle'),
        message: t('common.saveStatus.leaveMessage'),
        confirmLabel: t('common.saveStatus.leaveConfirm'),
        cancelLabel: t('common.cancel'),
        variant: 'destructive',
      });
      if (!leaves) {
        return false;
      }
      stuck.forEach((item) => {
        item.autosave.discardAndStop();
        item.onLeaveWithoutSaving?.();
      });
    }
    autosaves.forEach((item) => void item.autosave.saveNow());
    return true;
  }

  onBeforeRouteLeave(saveOrAskBeforeLeaving);
  // Changing only the params (another thread or task) runs no leave guard.
  onBeforeRouteUpdate(
    (to, from) => to.path === from.path || saveOrAskBeforeLeaving(),
  );

  tryOnScopeDispose(() => {
    mountedAutosaves.delete(mounted);
    void autosave.saveNow();
  });

  useEventListener(document, 'visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      void autosave.saveNow();
    }
  });

  return autosave;
}
