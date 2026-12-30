import type { Ref } from 'vue';
import { createAutosaveQueue } from '~/composables/autosave/autosave-queue';
import type {
  Autosave,
  AutosaveOptions,
  AutosaveQueue,
} from '~/composables/autosave/autosave-queue';

export interface RetryMessageActions {
  retry: () => void;
  /** The user closed the message. Ignored when the message was removed from code. */
  giveUp: () => void;
}

/** The stored text that rejected a save. */
export interface TextConflict {
  readonly text: string;
  readonly version: number;
  /** False when the record takes no edits any more, so the user's text can't replace it. */
  readonly isReplaceable: boolean;
}

/** Which stored version the edits are based on. It travels with unsaved text to a new form. */
export interface TextBase {
  readonly version: Ref<number | undefined>;
  readonly conflict: Ref<TextConflict | undefined>;
}

/** What one autosave saves: a record and field. Its text left behind is typed by it. */
export interface AutosaveKey<T> {
  readonly id: string;
  readonly recordId: string;
  /** By record id, shared by all keys of one kind. */
  readonly leftBehind: Map<string, LeftBehindAutosave<T>>;
}

interface HandedOverText<T> {
  value: T;
  error: unknown;
  /** A send of exactly this value that is still under way. */
  running?: Promise<unknown>;
  textBase: TextBase | undefined;
  hasConflict: boolean;
}

interface OpenAutosave {
  discard: () => void;
}

interface LeftBehindAutosave<T> extends OpenAutosave {
  handOver: () => HandedOverText<T> | undefined;
}

export interface KeyedAutosaveOptions<T> extends AutosaveOptions<T> {
  autosaveKey: AutosaveKey<T>;
  /** The record's name for the retry message, read when the component goes. */
  getItemName?: () => string | undefined;
  /** Runs when the user gives up unsaved edits, by leaving or by closing the retry message. */
  onLeaveWithoutSaving?: () => void;
  /** Reports a save that failed after the component went. Returns how to remove the message. */
  showRetryMessage: (
    error: unknown,
    actions: RetryMessageActions,
    itemName: string | undefined,
  ) => () => void;
  /** `showRetryMessage` for a conflict, which no retry can solve. */
  showConflictMessage?: (
    actions: Pick<RetryMessageActions, 'giveUp'>,
    itemName: string | undefined,
  ) => () => void;
  /** The base of versioned text, handed on together with the unsaved text. */
  getTextBase?: () => TextBase;
}

export interface KeyedAutosave<T>
  extends Autosave, Pick<AutosaveQueue<T>, 'sendOverConflict' | 'adoptStored'> {
  /** Text taken over from a form that was left. The new form must start with it. */
  restoredValue: T | undefined;
  /** The base that text was written on. */
  restoredTextBase: TextBase | undefined;
  /** The component is gone: unsaved text stays retryable until saved, taken over or given up. */
  leaveBehind: () => void;
}

/** Every autosave whose text is not yet dropped, mounted or left behind. */
const openAutosaves = new Set<OpenAutosave>();
const lastTurns = new Map<string, Promise<void>>();

/** The keys of one kind of text, e.g. `defineAutosaveKeys<string>('task-title')`. */
export function defineAutosaveKeys<T>(kind: string) {
  const leftBehind = new Map<string, LeftBehindAutosave<T>>();
  return (recordId: string): AutosaveKey<T> => ({
    id: `${kind}:${recordId}`,
    recordId,
    leftBehind,
  });
}

/** Drops the text left behind under this key and removes its message. */
export function discardLeftBehindAutosave<T>(autosaveKey: AutosaveKey<T>) {
  autosaveKey.leftBehind.get(autosaveKey.recordId)?.discard();
}

/** Drops all unsaved text, e.g. when the user signs out. */
export function discardAllAutosaves() {
  [...openAutosaves].forEach((autosave) => autosave.discard());
}

/** Saves of one key run one after another, so older text never lands after newer text. */
function saveInTurn(keyId: string, save: () => Promise<void>): Promise<void> {
  const previous = lastTurns.get(keyId);
  const turn = previous ? previous.then(save, save) : save();
  lastTurns.set(keyId, turn);
  const forgetTurn = () => {
    if (lastTurns.get(keyId) === turn) {
      lastTurns.delete(keyId);
    }
  };
  void turn.then(forgetTurn, forgetTurn);
  return turn;
}

/**
 * An autosave queue that can still be retried after its component is gone. A new one of the
 * same key takes the unsaved text over, so it has one owner: the message or the open form.
 */
export function createKeyedAutosave<T>({
  autosaveKey,
  getItemName,
  onLeaveWithoutSaving,
  showRetryMessage,
  showConflictMessage,
  getTextBase,
  ...options
}: KeyedAutosaveOptions<T>): KeyedAutosave<T> {
  const { id, recordId, leftBehind } = autosaveKey;
  let isStopped = false;
  let isLeftBehind = false;
  let itemName: string | undefined;
  let lastError: unknown;
  let removeMessage: (() => void) | undefined;
  let sending: { value: T; send: Promise<unknown> } | undefined;
  let restoredRunning: Promise<unknown> | undefined;

  const queue = createAutosaveQueue({
    ...options,
    save: (value, context) =>
      saveInTurn(id, async () => {
        // Newer text may have been saved while this one waited for its turn.
        if (isStopped) {
          return;
        }
        const send = options.save(value, context);
        sending = { value, send };
        try {
          await send;
        } finally {
          sending = undefined;
        }
        if (!isStopped && leftBehind.get(recordId) !== self) {
          discardLeftBehindAutosave(autosaveKey);
        }
      }),
    onFailed: report,
  });

  const self: LeftBehindAutosave<T> = { discard, handOver };

  function report(error: unknown) {
    lastError = error;
    if (isLeftBehind) {
      showMessage();
    } else {
      options.onFailed?.(error);
    }
  }

  function showMessage() {
    removeMessage =
      queue.hasConflict() && showConflictMessage
        ? showConflictMessage({ giveUp }, itemName)
        : showRetryMessage(lastError, { retry, giveUp }, itemName);
  }

  function handOver(): HandedOverText<T> | undefined {
    const unsaved = queue.unsavedText();
    if (!unsaved) {
      return undefined;
    }
    const isBeingSent =
      sending !== undefined && sending.value === unsaved.value;
    const earlier = queue.isRestored() ? restoredRunning : undefined;
    return {
      value: unsaved.value,
      error: lastError,
      running: isBeingSent ? sending?.send : earlier,
      textBase: getTextBase?.(),
      hasConflict: queue.hasConflict(),
    };
  }

  function takeOver({ value, error, running, hasConflict }: HandedOverText<T>) {
    lastError = error;
    restoredRunning = running;
    queue.restore(value, { isSending: running !== undefined, hasConflict });
    void running?.then(
      () => {
        restoredRunning = undefined;
        if (queue.settleRestored()) {
          forgetSelf();
        }
      },
      (sendError: unknown) => {
        restoredRunning = undefined;
        const outcome = queue.rejectRestored(sendError);
        if (outcome === 'saved') {
          forgetSelf();
        }
        if (outcome === 'unsaved') {
          report(sendError);
        }
      },
    );
  }

  function discardAndStop() {
    isStopped = true;
    queue.discardAndStop();
  }

  function discard() {
    // Removed first, so the closing message doesn't count as the user giving up.
    if (leftBehind.get(recordId) === self) {
      leftBehind.delete(recordId);
    }
    openAutosaves.delete(self);
    discardAndStop();
    removeMessage?.();
  }

  function forgetSelf() {
    if (leftBehind.get(recordId) === self) {
      discard();
    }
  }

  async function saveLeftBehind() {
    const isSaved = await queue.saveNow();
    if (isSaved) {
      forgetSelf();
    }
  }

  function retry() {
    void saveLeftBehind();
  }

  function giveUp() {
    if (leftBehind.get(recordId) !== self) {
      return;
    }
    discard();
    onLeaveWithoutSaving?.();
  }

  function leaveBehind() {
    queue.detach();
    isLeftBehind = true;
    itemName = getItemName?.();
    // Text the form never touched goes back to the message, without being sent.
    const isUntouched = queue.isRestored() && !options.isRecordDiscarded?.();
    if (!isUntouched) {
      void saveLeftBehind();
    }
    if (!queue.hasUnsavedChanges.value) {
      openAutosaves.delete(self);
      return;
    }
    discardLeftBehindAutosave(autosaveKey);
    leftBehind.set(recordId, self);
    // A conflict found before leaving is not sent again, so nothing else would report it.
    const waitsForUser = queue.hasConflict() && !queue.isSaving();
    if ((isUntouched || waitsForUser) && !restoredRunning) {
      showMessage();
    }
  }

  const previous = leftBehind.get(recordId)?.handOver();
  discardLeftBehindAutosave(autosaveKey);
  openAutosaves.add(self);
  if (previous) {
    takeOver(previous);
  }

  return {
    ...queue,
    restoredValue: previous?.value,
    restoredTextBase: previous?.textBase,
    discardAndStop,
    leaveBehind,
  };
}
