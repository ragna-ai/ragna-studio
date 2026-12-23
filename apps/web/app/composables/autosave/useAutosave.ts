import { tryOnScopeDispose, useEventListener } from '@vueuse/core';
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router';
import {
  isRetryableSaveError,
  type Autosave,
} from '~/composables/autosave/autosave-queue';
import {
  createKeyedAutosave,
  discardLeftBehindAutosave,
  type KeyedAutosave,
  type KeyedAutosaveOptions,
} from '~/composables/autosave/keyed-autosave';
import { toErrorMessage } from '~/lib/api-error';
import { toast } from '~/lib/toast';

export type UseAutosaveOptions<T> = Omit<
  KeyedAutosaveOptions<T>,
  'showRetryMessage'
>;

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
 * hidden or the component unmounts, and the error toast.
 */
export function useAutosave<T>(
  options: UseAutosaveOptions<T>,
): KeyedAutosave<T> {
  const { autosaveKey, onLeaveWithoutSaving } = options;
  const { t } = useI18n();
  const { confirm } = useConfirmDialog();

  // A rejected save won't pass on a later try, so don't blame the connection.
  function failureMessage(error: unknown): string {
    return isRetryableSaveError(error)
      ? t('common.saveStatus.failedToast')
      : toErrorMessage(error, t('common.saveStatus.rejectedToast'));
  }

  let failureToastId: string | number | undefined;

  const autosave = createKeyedAutosave({
    ...options,
    onFailed: (error) => {
      failureToastId = toast.error(failureMessage(error));
      options.onFailed?.(error);
    },
    showRetryMessage: (error, { retry, giveUp }, itemName) => {
      // A save that failed just before the component went was already reported without a retry.
      if (failureToastId !== undefined) {
        toast.dismiss(failureToastId);
        failureToastId = undefined;
      }
      const id = toast.error(failureMessage(error), {
        description: itemName,
        action: { label: t('common.saveStatus.retry'), onClick: retry },
        onDismiss: giveUp,
      });
      return () => toast.dismiss(id);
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
    autosaves.forEach((item) => void item.autosave.saveEdits());
    return true;
  }

  onBeforeRouteLeave(saveOrAskBeforeLeaving);
  // Changing only the params (another thread or task) runs no leave guard.
  onBeforeRouteUpdate(
    (to, from) => to.path === from.path || saveOrAskBeforeLeaving(),
  );

  tryOnScopeDispose(() => {
    mountedAutosaves.delete(mounted);
    autosave.leaveBehind();
  });

  useEventListener(document, 'visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      void autosave.saveEdits();
    }
  });

  // For a record that was deleted, sent or discarded, so older text of it goes too.
  function discardAndStop() {
    autosave.discardAndStop();
    discardLeftBehindAutosave(autosaveKey);
  }

  return { ...autosave, discardAndStop };
}
