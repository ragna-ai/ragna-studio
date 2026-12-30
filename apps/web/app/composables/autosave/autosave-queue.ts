import { useQueryClient } from '@tanstack/vue-query';
import type { QueryClient } from '@tanstack/vue-query';
import { computed, ref, toValue } from 'vue';
import type { ComputedRef, MaybeRef, MaybeRefOrGetter } from 'vue';

export type AutosaveStatus =
  | 'saved'
  | 'saving'
  | 'failed'
  | 'blocked'
  | 'conflict';

/**
 * What a rejected save means. `conflict` waits for the user's decision, `saved` means the record
 * already holds the latest text.
 */
export type SaveRejection = 'failed' | 'conflict' | 'saved';

/** `now` for `saveNow()` (leave, send, status button), `pause` for timer saves. */
export type AutosaveTrigger = 'now' | 'pause';

export interface AutosaveSaveContext {
  trigger: AutosaveTrigger;
}

export interface AutosaveOptions<T> {
  /** Called only when a save starts, so the editor serialises once per save, not per keystroke. */
  getValue: () => T;
  save: (value: T, context: AutosaveSaveContext) => Promise<unknown>;
  /** Skips a save when the current value matches the last saved one. Not called for the first save. Default `===`. */
  isUnchanged?: (current: T, lastSaved: T) => boolean;
  /** False keeps the edits unsent and the status `blocked`. */
  canSave?: MaybeRefOrGetter<boolean>;
  /** True while the record is being deleted and afterwards: edits are dropped, not saved. */
  isRecordDiscarded?: () => boolean;
  /** Called with a rejected save and the newest text. Default `failed`. */
  classifyRejection?: (error: unknown, latestValue: T) => SaveRejection;
  /**
   * Called once when saves start failing, and not again until a save succeeds.
   * After `detach` on every failure, and on every conflict.
   */
  onFailed?: (error: unknown) => void;
  /** Quiet time after the last edit before a save starts. */
  debounceMs?: number;
  /** Longest an edit waits while the user keeps typing. */
  maxWaitMs?: number;
}

export interface Autosave {
  status: ComputedRef<AutosaveStatus>;
  /** True while edits are unsent or a save is still running. */
  hasUnsavedChanges: ComputedRef<boolean>;
  /** The form calls this on every edit. */
  markChanged: () => void;
  /**
   * Saves now, skipping the timers. Resolves once the content as of this call
   * is saved (after a save in flight and its follow-up), false when it could not be.
   */
  saveNow: () => Promise<boolean>;
  /**
   * `saveNow()` for saves the user didn't ask for (blur, hidden tab, leaving, closing a panel):
   * restored text that nobody edited stays unsent.
   */
  saveEdits: () => Promise<boolean>;
  /** Drops pending edits and stops the queue for good, without saving (delete, sent, discarded). */
  discardAndStop: () => void;
}

export interface RestoreState {
  isSending: boolean;
  hasConflict: boolean;
}

export interface AutosaveQueue<T> extends Autosave {
  /**
   * The component is going away: reads unsent content now and never calls `getValue` or `canSave`
   * again. A failed value is kept for the next `saveNow()`. Blocked edits are dropped.
   */
  detach: () => void;
  /**
   * Starts with unsaved text: `conflict` if it has one, else `saving` while an earlier send of it
   * still runs, else `failed`.
   */
  restore: (value: T, state: RestoreState) => void;
  /** True from `restore` until the user edits or saves. */
  isRestored: () => boolean;
  /** That earlier send succeeded. False when the user has acted since. */
  settleRestored: () => boolean;
  /** That earlier send was rejected. `ignored` when the user has acted since. */
  rejectRestored: (error: unknown) => 'saved' | 'unsaved' | 'ignored';
  hasConflict: () => boolean;
  isSaving: () => boolean;
  /** Sends the newest text although a conflict is open. The conflict ends when this succeeds. */
  sendOverConflict: () => Promise<boolean>;
  /** The record holds this text now: drops pending edits and an open conflict, sends nothing. */
  adoptStored: (value: T) => void;
  /** The newest text that isn't saved, undefined when there is none. */
  unsavedText: () => { value: T } | undefined;
}

export const AUTOSAVE_DEBOUNCE_MS = 2000;
export const AUTOSAVE_MAX_WAIT_MS = 10_000;

const MAX_RETRIES = 4;
const RETRY_BASE_DELAY_MS = 2000;
const RETRY_JITTER_RATIO = 0.25;
const MAX_RETRY_AFTER_MS = 60_000;

interface PendingQueue {
  isRecordDiscarded: () => boolean;
}

const pendingQueues = new Set<PendingQueue>();

function warnBeforeLeaving(event: BeforeUnloadEvent) {
  // A save that failed before its record was discarded has nothing left to lose.
  if ([...pendingQueues].some((queue) => !queue.isRecordDiscarded())) {
    event.preventDefault();
  }
}

/**
 * Queues with unsaved edits or a save in flight, also after their component
 * unmounted. The one `beforeunload` listener lives only while this is not empty.
 */
function trackPending(queue: PendingQueue, isPending: boolean) {
  const wasEmpty = pendingQueues.size === 0;
  if (isPending) {
    pendingQueues.add(queue);
  } else {
    pendingQueues.delete(queue);
  }
  if (typeof window === 'undefined') {
    return;
  }
  if (wasEmpty && pendingQueues.size > 0) {
    window.addEventListener('beforeunload', warnBeforeLeaving);
  }
  if (!wasEmpty && pendingQueues.size === 0) {
    window.removeEventListener('beforeunload', warnBeforeLeaving);
  }
}

/**
 * Keeps at most one save in flight. Edits made during a save are sent after
 * it as one follow-up with the newest content, when the timers say so.
 */
export function createAutosaveQueue<T>(
  options: AutosaveOptions<T>,
): AutosaveQueue<T> {
  const debounceMs = options.debounceMs ?? AUTOSAVE_DEBOUNCE_MS;
  const maxWaitMs = options.maxWaitMs ?? AUTOSAVE_MAX_WAIT_MS;
  const isUnchanged =
    options.isUnchanged ??
    ((current: T, lastSaved: T) => current === lastSaved);

  const hasPendingEdits = ref(false);
  const isSaving = ref(false);
  const hasFailed = ref(false);
  const hasConflict = ref(false);

  const isRecordDiscarded = () => options.isRecordDiscarded?.() ?? false;
  const pendingQueue: PendingQueue = { isRecordDiscarded };
  let debounceTimer: ReturnType<typeof setTimeout> | undefined;
  let maxWaitTimer: ReturnType<typeof setTimeout> | undefined;
  let runningSaves: Promise<boolean> | null = null;
  let isDiscarded = false;
  let isDetached = false;
  let isRestored = false;
  let sendingValue: { value: T } | undefined;
  let saveNowRequested = false;
  let pauseSaveDue = false;
  let hasReportedFailure = false;
  let lastSaved: { value: T } | undefined;
  let capturedFollowUp: { value: T } | undefined;

  const isBlocked = () =>
    !isDetached && options.canSave !== undefined && !toValue(options.canSave);

  const hasUnsavedChanges = computed(
    () => hasPendingEdits.value || isSaving.value,
  );

  const status = computed<AutosaveStatus>(() => {
    if (hasConflict.value) {
      return 'conflict';
    }
    if (hasPendingEdits.value && isBlocked()) {
      return 'blocked';
    }
    if (hasFailed.value) {
      return 'failed';
    }
    return hasUnsavedChanges.value ? 'saving' : 'saved';
  });

  function clearTimers() {
    clearTimeout(debounceTimer);
    clearTimeout(maxWaitTimer);
    debounceTimer = undefined;
    maxWaitTimer = undefined;
  }

  function updateLeaveWarning() {
    trackPending(pendingQueue, hasUnsavedChanges.value);
  }

  function dropPendingEdits() {
    clearTimers();
    saveNowRequested = false;
    pauseSaveDue = false;
    capturedFollowUp = undefined;
    hasPendingEdits.value = false;
    hasFailed.value = false;
    hasConflict.value = false;
  }

  function adoptStored(value: T) {
    dropPendingEdits();
    lastSaved = { value };
    isRestored = false;
    updateLeaveWarning();
  }

  function latestValue(sentValue: T): T {
    if (capturedFollowUp) {
      return capturedFollowUp.value;
    }
    return !isDetached && hasPendingEdits.value
      ? options.getValue()
      : sentValue;
  }

  function classify(error: unknown, value: T): SaveRejection {
    return options.classifyRejection?.(error, value) ?? 'failed';
  }

  function reportFailure(error: unknown) {
    // Nothing but the report shows a failure once the component is gone.
    if (hasReportedFailure && !isDetached) {
      return;
    }
    hasReportedFailure = true;
    options.onFailed?.(error);
  }

  /** Sends one value. Resolves false when the save failed. */
  async function sendValue(
    value: T,
    trigger: AutosaveTrigger,
  ): Promise<boolean> {
    isSaving.value = true;
    sendingValue = { value };
    try {
      await options.save(value, { trigger });
      lastSaved = { value };
      hasFailed.value = false;
      hasConflict.value = false;
      hasReportedFailure = false;
      return true;
    } catch (error) {
      if (isDiscarded || isRecordDiscarded()) {
        return false;
      }
      const latest = latestValue(value);
      const rejection = classify(error, latest);
      if (rejection === 'saved') {
        adoptStored(latest);
        return true;
      }
      hasPendingEdits.value = true;
      if (isDetached) {
        capturedFollowUp ??= { value };
      }
      if (rejection === 'conflict') {
        hasConflict.value = true;
        clearTimers();
        saveNowRequested = false;
        pauseSaveDue = false;
        options.onFailed?.(error);
        return false;
      }
      hasFailed.value = true;
      reportFailure(error);
      return false;
    } finally {
      isSaving.value = false;
    }
  }

  async function runSaves(firstTrigger: AutosaveTrigger): Promise<boolean> {
    let trigger = firstTrigger;
    while (hasPendingEdits.value && !isDiscarded) {
      if (isRecordDiscarded()) {
        dropPendingEdits();
        return true;
      }
      if (isBlocked()) {
        return false;
      }
      clearTimers();
      saveNowRequested = false;
      pauseSaveDue = false;
      hasPendingEdits.value = false;
      const value = capturedFollowUp
        ? capturedFollowUp.value
        : options.getValue();
      capturedFollowUp = undefined;
      if (lastSaved && isUnchanged(value, lastSaved.value)) {
        continue;
      }
      const isSaved = await sendValue(value, trigger);
      updateLeaveWarning();
      if (!isSaved) {
        return false;
      }
      const startsFollowUpNow = saveNowRequested || pauseSaveDue;
      if (!startsFollowUpNow) {
        return true;
      }
      trigger = saveNowRequested ? 'now' : 'pause';
    }
    return true;
  }

  function trackRun(run: Promise<boolean>): Promise<boolean> {
    runningSaves = run.finally(() => {
      runningSaves = null;
      updateLeaveWarning();
    });
    return runningSaves;
  }

  function startSaves(trigger: AutosaveTrigger): Promise<boolean> {
    return trackRun(runSaves(trigger));
  }

  function sendOverConflict(): Promise<boolean> {
    if (!hasConflict.value || isDiscarded || runningSaves) {
      return runningSaves ?? Promise.resolve(false);
    }
    isRestored = false;
    const value = capturedFollowUp
      ? capturedFollowUp.value
      : options.getValue();
    capturedFollowUp = undefined;
    hasPendingEdits.value = false;
    const run = sendValue(value, 'now').then((isSaved) => {
      // Edits made meanwhile started no timers, because of the conflict.
      if (isSaved && hasPendingEdits.value) {
        scheduleSave();
      }
      return isSaved;
    });
    return trackRun(run);
  }

  function saveNow(): Promise<boolean> {
    clearTimers();
    if (isDiscarded) {
      return Promise.resolve(true);
    }
    if (hasConflict.value) {
      return runningSaves ?? Promise.resolve(false);
    }
    isRestored = false;
    if (runningSaves) {
      saveNowRequested = hasPendingEdits.value;
      // The editor may be gone when the follow-up starts, so read its content now.
      if (hasPendingEdits.value && !isDetached) {
        capturedFollowUp = { value: options.getValue() };
      }
      return runningSaves;
    }
    if (!hasPendingEdits.value) {
      return Promise.resolve(true);
    }
    return startSaves('now');
  }

  function saveEdits(): Promise<boolean> {
    return isRestored ? Promise.resolve(false) : saveNow();
  }

  function saveAfterPause() {
    if (hasConflict.value) {
      return;
    }
    if (runningSaves) {
      pauseSaveDue = true;
      clearTimers();
      return;
    }
    void startSaves('pause');
  }

  function markChanged() {
    if (isDiscarded || isDetached) {
      return;
    }
    capturedFollowUp = undefined;
    isRestored = false;
    hasPendingEdits.value = true;
    if (!hasConflict.value) {
      hasFailed.value = false;
      scheduleSave();
    }
    updateLeaveWarning();
  }

  function scheduleSave() {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(saveAfterPause, debounceMs);
    maxWaitTimer ??= setTimeout(saveAfterPause, maxWaitMs);
  }

  function discardAndStop() {
    isDiscarded = true;
    dropPendingEdits();
    updateLeaveWarning();
  }

  function detach() {
    if (hasPendingEdits.value) {
      // Restored text was saveable before, and its form may not be ready to judge it.
      if (!isRestored && !hasConflict.value && isBlocked()) {
        dropPendingEdits();
      } else {
        capturedFollowUp ??= { value: options.getValue() };
      }
    }
    isDetached = true;
    updateLeaveWarning();
  }

  function restore(value: T, state: RestoreState) {
    isRestored = true;
    capturedFollowUp = { value };
    hasPendingEdits.value = true;
    hasConflict.value = state.hasConflict;
    hasFailed.value = !state.isSending && !state.hasConflict;
    updateLeaveWarning();
  }

  function settleRestored(): boolean {
    if (isDiscarded) {
      return false;
    }
    if (isRestored && capturedFollowUp) {
      adoptStored(capturedFollowUp.value);
      return true;
    }
    // A send that kept the user's text over a conflict ends it, whatever was typed since.
    if (hasConflict.value) {
      hasConflict.value = false;
      if (hasPendingEdits.value) {
        scheduleSave();
      }
    }
    return false;
  }

  function rejectRestored(error: unknown): 'saved' | 'unsaved' | 'ignored' {
    if (!isRestored || isDiscarded || !capturedFollowUp) {
      return 'ignored';
    }
    const { value } = capturedFollowUp;
    const rejection = classify(error, value);
    if (rejection === 'saved') {
      adoptStored(value);
      return 'saved';
    }
    if (rejection === 'conflict') {
      hasConflict.value = true;
    } else {
      hasFailed.value = true;
    }
    return 'unsaved';
  }

  function unsavedText() {
    return capturedFollowUp ?? (isSaving.value ? sendingValue : undefined);
  }

  return {
    status,
    hasUnsavedChanges,
    markChanged,
    saveNow,
    saveEdits,
    discardAndStop,
    detach,
    restore,
    isRestored: () => isRestored,
    settleRestored,
    rejectRestored,
    hasConflict: () => hasConflict.value,
    isSaving: () => isSaving.value,
    sendOverConflict,
    adoptStored,
    unsavedText,
  };
}

interface ErrorWithResponse {
  status?: unknown;
  statusCode?: unknown;
  response?: { headers?: { get?: (name: string) => string | null } };
}

function asErrorWithResponse(error: unknown): ErrorWithResponse {
  return typeof error === 'object' && error !== null ? error : {};
}

function httpStatusOf(error: unknown): number | undefined {
  const { status, statusCode } = asErrorWithResponse(error);
  const value = status ?? statusCode;
  return typeof value === 'number' ? value : undefined;
}

/** Network errors, `5xx` and `429` can pass on a later try. Every other `4xx` is final. */
export function isRetryableSaveError(error: unknown): boolean {
  const status = httpStatusOf(error);
  if (status === undefined) {
    return true;
  }
  return status >= 500 || status === 429;
}

function retryAfterMs(error: unknown): number {
  const header =
    asErrorWithResponse(error).response?.headers?.get?.('retry-after');
  if (!header) {
    return 0;
  }
  const seconds = Number(header);
  if (Number.isFinite(seconds)) {
    return seconds * 1000;
  }
  const dateMs = Date.parse(header);
  return Number.isNaN(dateMs) ? 0 : Math.max(0, dateMs - Date.now());
}

/**
 * Milliseconds to wait before retry number `failureCount + 1`: 2, 4, 8, 16 s
 * plus up to 25 % jitter. A `429` waits at least as long as its `Retry-After`.
 */
export function autosaveRetryDelay(
  failureCount: number,
  error: unknown,
): number {
  const base = RETRY_BASE_DELAY_MS * 2 ** failureCount;
  const delay = base * (1 + Math.random() * RETRY_JITTER_RATIO);
  return Math.max(delay, retryAfterMs(error));
}

export function shouldRetrySave(failureCount: number, error: unknown): boolean {
  return (
    failureCount < MAX_RETRIES &&
    isRetryableSaveError(error) &&
    retryAfterMs(error) <= MAX_RETRY_AFTER_MS
  );
}

export type AutosaveResource =
  | 'document'
  | 'task'
  | 'workflow'
  | 'email-draft'
  | 'email-category';

/** Identifies the saves of one resource, e.g. to wait for them before showing it again. */
export function autosaveMutationKey(
  resource: AutosaveResource,
  id: MaybeRef<string>,
) {
  return ['autosave', resource, id] as const;
}

/**
 * Spread into every autosave mutation. Offline pauses the retries until the
 * connection returns. Sets the mutation key and cancels the record's running
 * detail reads before the save writes the cache, so a late read can't put old
 * content back. `onMutate` is the feature's own cache write and runs after the
 * cancel. Call it inside a composable (it reads the query client).
 */
export function autosaveMutationOptions<TVariables>(
  resource: AutosaveResource,
  id: MaybeRef<string>,
  detailKey: (variables: TVariables) => readonly unknown[],
  onMutate?: (variables: TVariables) => void | Promise<void>,
) {
  const queryClient = useQueryClient();
  return {
    retry: shouldRetrySave,
    retryDelay: autosaveRetryDelay,
    mutationKey: autosaveMutationKey(resource, id),
    onMutate: async (variables: TVariables) => {
      await queryClient.cancelQueries({ queryKey: detailKey(variables) });
      await onMutate?.(variables);
    },
  };
}

/** True while any autosave of the record is running, whatever its resource. */
export function hasPendingAutosave(
  queryClient: QueryClient,
  recordId: string,
): boolean {
  return (
    queryClient.isMutating({
      predicate: ({ options }) => {
        const [scope, , id] = options.mutationKey ?? [];
        return scope === 'autosave' && id === recordId;
      },
    }) > 0
  );
}
