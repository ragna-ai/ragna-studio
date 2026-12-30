import { useQueryClient, type QueryClient } from '@tanstack/vue-query';
import { computed, ref, toValue } from 'vue';
import type { ComputedRef, MaybeRef, MaybeRefOrGetter } from 'vue';

export type AutosaveStatus =
  | 'saved'
  | 'saving'
  | 'failed'
  | 'blocked'
  | 'conflict';

/** `saved` means the record already holds the latest text. */
export type SaveRejection = 'failed' | 'conflict' | 'saved';

/** `now` for `saveNow()`, `pause` for timer saves. */
export type AutosaveTrigger = 'now' | 'pause';

export interface AutosaveSaveContext {
  trigger: AutosaveTrigger;
}

export interface AutosaveOptions<T> {
  /** Read only when a save starts, so nothing is serialised per keystroke. */
  getValue: () => T;
  save: (value: T, context: AutosaveSaveContext) => Promise<unknown>;
  /** Not called for the first save. Default `===`. */
  isUnchanged?: (current: T, lastSaved: T) => boolean;
  /** False keeps the edits unsent and the status `blocked`. */
  canSave?: MaybeRefOrGetter<boolean>;
  /** True makes edits get dropped instead of saved. */
  isRecordDiscarded?: () => boolean;
  /** Default `failed`. */
  classifyRejection?: (error: unknown, latestValue: T) => SaveRejection;
  /** Once per failure streak. After `detach`, on every failure and conflict. */
  onFailed?: (error: unknown) => void;
  debounceMs?: number;
  maxWaitMs?: number;
}

export interface Autosave {
  status: ComputedRef<AutosaveStatus>;
  hasUnsavedChanges: ComputedRef<boolean>;
  markChanged: () => void;
  /** Resolves false when the content as of this call couldn't be saved. */
  saveNow: () => Promise<boolean>;
  /** For saves the user didn't ask for: restored, unedited text stays unsent. */
  saveEdits: () => Promise<boolean>;
  discardAndStop: () => void;
}

export interface RestoreState {
  isSending: boolean;
  hasConflict: boolean;
}

export interface AutosaveQueue<T> extends Autosave {
  /** Never calls `getValue` or `canSave` again. A failed value is kept for the next `saveNow()`. */
  detach: () => void;
  /** `conflict`, else `saving` while an earlier send still runs, else `failed`. */
  restore: (value: T, state: RestoreState) => void;
  isRestored: () => boolean;
  /** False when the user has acted since. */
  settleRestored: () => boolean;
  /** `ignored` when the user has acted since. */
  rejectRestored: (error: unknown) => 'saved' | 'unsaved' | 'ignored';
  hasConflict: () => boolean;
  isSaving: () => boolean;
  sendOverConflict: () => Promise<boolean>;
  /** Drops pending edits and an open conflict, sends nothing. */
  adoptStored: (value: T) => void;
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
  // A discarded record has nothing left to lose.
  if ([...pendingQueues].some((queue) => !queue.isRecordDiscarded())) {
    event.preventDefault();
  }
}

/** Includes queues of unmounted components. `beforeunload` is only listened to while non-empty. */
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

/** At most one save in flight. Edits made meanwhile go out as one follow-up. */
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
    // Once the component is gone, only the report shows a failure.
    if (hasReportedFailure && !isDetached) {
      return;
    }
    hasReportedFailure = true;
    options.onFailed?.(error);
  }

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
      // The conflict kept these edits from starting timers.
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
    // A send that kept the user's text ends the conflict, whatever was typed since.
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

/** Network errors, `5xx` and `429` can pass later. Every other `4xx` is final. */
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

/** 2, 4, 8, 16 s plus jitter. A `429` waits at least its `Retry-After`. */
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

export function autosaveMutationKey(
  resource: AutosaveResource,
  id: MaybeRef<string>,
) {
  return ['autosave', resource, id] as const;
}

/** Cancels running detail reads before the save writes the cache, so a late read can't restore old content. */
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
