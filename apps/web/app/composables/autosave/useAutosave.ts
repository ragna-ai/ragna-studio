import { tryOnScopeDispose, useEventListener } from '@vueuse/core';
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router';
import { isRetryableSaveError } from '~/composables/autosave/autosave-queue';
import type { Autosave } from '~/composables/autosave/autosave-queue';
import { showConflictMessage } from '~/composables/autosave/conflict-message';
import {
  createKeyedAutosave,
  discardLeftBehindAutosave,
} from '~/composables/autosave/keyed-autosave';
import type {
  KeyedAutosave,
  KeyedAutosaveOptions,
} from '~/composables/autosave/keyed-autosave';
import {
  createVersionedAutosave,
  readEditConflict,
} from '~/composables/autosave/versioned-autosave';
import type {
  VersionedAutosave,
  VersionedAutosaveOptions,
} from '~/composables/autosave/versioned-autosave';
import { toErrorMessage } from '~/lib/api-error';
import { toast } from '~/lib/toast';

export interface LeaveQuestion {
  title: string;
  message: string;
}

type AutosaveMessages = 'showRetryMessage' | 'showConflictMessage';

interface PageOptions {
  /** What to ask when leaving would lose something the autosave doesn't save. */
  getLeaveQuestion?: () => LeaveQuestion | undefined;
}

export type UseAutosaveOptions<T> = Omit<
  KeyedAutosaveOptions<T>,
  AutosaveMessages
> &
  PageOptions;

export type UseVersionedAutosaveOptions = Omit<
  VersionedAutosaveOptions,
  AutosaveMessages
> &
  PageOptions & {
    /** Opens the record again, for the message about a conflict found after leaving. */
    openItem: () => void;
  };

type MountOptions<T> = Pick<
  UseAutosaveOptions<T>,
  'autosaveKey' | 'onFailed' | 'onLeaveWithoutSaving' | 'getLeaveQuestion'
> & { openItem?: () => void };

type AutosaveReports<T> = Required<
  Pick<KeyedAutosaveOptions<T>, 'onFailed' | AutosaveMessages>
>;

interface MountedAutosave {
  autosave: Autosave;
  onLeaveWithoutSaving?: () => void;
  getLeaveQuestion?: () => LeaveQuestion | undefined;
}

/** The autosaves of the page that is open. Route leave treats them as one group. */
const mountedAutosaves = new Set<MountedAutosave>();

function needsDecisionBeforeLeaving({ autosave }: MountedAutosave): boolean {
  return ['failed', 'blocked', 'conflict'].includes(autosave.status.value);
}

export function useAutosave<T>(
  options: UseAutosaveOptions<T>,
): KeyedAutosave<T> {
  return useMountedAutosave(options, (reports) =>
    createKeyedAutosave({ ...options, ...reports }),
  );
}

/** `useAutosave` for a text with a version: a change made elsewhere is never overwritten. */
export function useVersionedAutosave(
  options: UseVersionedAutosaveOptions,
): VersionedAutosave {
  return useMountedAutosave(options, (reports) =>
    createVersionedAutosave({ ...options, ...reports }),
  );
}

/**
 * Saves edits after a pause and at least every `maxWaitMs`, one request at a
 * time. Adds what needs a component: saving when the user leaves, the tab is
 * hidden or the component unmounts, and the error toast.
 */
function useMountedAutosave<T, A extends KeyedAutosave<T>>(
  options: MountOptions<T>,
  createAutosave: (reports: AutosaveReports<T>) => A,
): A {
  const { autosaveKey, onLeaveWithoutSaving, getLeaveQuestion } = options;
  const { t } = useI18n();
  const { confirm } = useConfirmDialog();

  // A rejected save won't pass on a later try, so don't blame the connection.
  function failureMessage(error: unknown): string {
    return isRetryableSaveError(error)
      ? t('common.saveStatus.failedToast')
      : toErrorMessage(error, t('common.saveStatus.rejectedToast'));
  }

  let failureToastId: string | number | undefined;

  // A save that failed just before the component went was already reported without a retry.
  function dismissFailureToast() {
    if (failureToastId !== undefined) {
      toast.dismiss(failureToastId);
      failureToastId = undefined;
    }
  }

  const autosave = createAutosave({
    onFailed: (error) => {
      // The open page shows a conflict itself.
      if (!readEditConflict(error)) {
        failureToastId = toast.error(failureMessage(error));
      }
      options.onFailed?.(error);
    },
    showConflictMessage: ({ giveUp }, itemName) => {
      dismissFailureToast();
      return showConflictMessage({
        autosaveId: autosaveKey.id,
        recordId: autosaveKey.recordId,
        title: t('common.saveStatus.conflictToast'),
        itemName,
        actionLabel: t('common.saveStatus.conflictOpen'),
        open: () => options.openItem?.(),
        giveUp,
      });
    },
    showRetryMessage: (error, { retry, giveUp }, itemName) => {
      dismissFailureToast();
      const id = toast.error(failureMessage(error), {
        description: itemName,
        action: { label: t('common.saveStatus.retry'), onClick: retry },
        onDismiss: giveUp,
      });
      return () => toast.dismiss(id);
    },
  });
  const mounted: MountedAutosave = {
    autosave,
    onLeaveWithoutSaving,
    getLeaveQuestion,
  };
  mountedAutosaves.add(mounted);

  // Never awaits the saves: a slow connection must not freeze navigation.
  // One question covers every autosave of the page.
  async function saveOrAskBeforeLeaving(): Promise<boolean> {
    const autosaves = [...mountedAutosaves];
    const stuck = autosaves.filter(needsDecisionBeforeLeaving);
    // Text that can't be saved comes first, so there is never a second dialog.
    const question: LeaveQuestion | undefined =
      stuck.length > 0
        ? {
            title: t('common.saveStatus.leaveTitle'),
            message: t('common.saveStatus.leaveMessage'),
          }
        : autosaves
            .map((item) => item.getLeaveQuestion?.())
            .find((candidate) => candidate !== undefined);
    if (question) {
      const leaves = await confirm({
        title: question.title,
        message: question.message,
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

  if (getLeaveQuestion) {
    // Closing or reloading the tab can only show the browser's own prompt.
    useEventListener(window, 'beforeunload', (event) => {
      if (getLeaveQuestion()) {
        event.preventDefault();
      }
    });
  }

  // For a record that was deleted, sent or discarded, so older text of it goes too.
  function discardAndStop() {
    autosave.discardAndStop();
    discardLeftBehindAutosave(autosaveKey);
  }

  return { ...autosave, discardAndStop };
}
