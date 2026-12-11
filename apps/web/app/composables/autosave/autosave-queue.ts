import { useQueryClient, type QueryClient } from '@tanstack/vue-query';
import { computed, ref, toValue } from 'vue';
import type { ComputedRef, MaybeRef, MaybeRefOrGetter } from 'vue';

export type AutosaveStatus = 'saved' | 'saving' | 'failed' | 'blocked';

export interface AutosaveSaveContext {
  /** True for `saveNow()` (leave, send, status button), false for timer saves. */
  isFlush: boolean;
}

export interface AutosaveOptions<T> {
  /** Called only when a save starts, so the editor serialises once per save, not per keystroke. */
  getValue: () => T;
  save: (value: T, context: AutosaveSaveContext) => Promise<unknown>;
  /** Skips a save whose value equals the last saved one. Default `===`. */
  isEqual?: (a: T, b: T) => boolean;
  /** False keeps the edits unsent and the status `blocked`. */
  canSave?: MaybeRefOrGetter<boolean>;
  /** Called once when saves fail, and not again until a save succeeds. Runs after unmount too. */
  onFailed?: () => void;
  /** Quiet time after the last edit before a save starts. */
  delayMs?: number;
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
  /** Drops pending edits and stops the queue without saving (delete, sent, discarded). */
  discard: () => void;
}

export const AUTOSAVE_DELAY_MS = 2000;
export const AUTOSAVE_MAX_WAIT_MS = 10_000;

const MAX_RETRIES = 4;
const RETRY_BASE_DELAY_MS = 2000;
const RETRY_JITTER_RATIO = 0.25;
const MAX_RETRY_AFTER_MS = 60_000;

const pendingQueues = new Set<object>();

function promptBeforeUnload(event: BeforeUnloadEvent) {
  event.preventDefault();
}

/**
 * Queues with unsaved edits or a save in flight, also after their component
 * unmounted. The one `beforeunload` listener lives only while this is not empty.
 */
function trackPending(queue: object, isPending: boolean) {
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
    window.addEventListener('beforeunload', promptBeforeUnload);
  }
  if (!wasEmpty && pendingQueues.size === 0) {
    window.removeEventListener('beforeunload', promptBeforeUnload);
  }
}

/**
 * Keeps at most one save in flight. Edits made during a save are sent after
 * it as one follow-up with the newest content, when the timers say so.
 */
export function createAutosaveQueue<T>(options: AutosaveOptions<T>): Autosave {
  const delayMs = options.delayMs ?? AUTOSAVE_DELAY_MS;
  const maxWaitMs = options.maxWaitMs ?? AUTOSAVE_MAX_WAIT_MS;
  const isEqual = options.isEqual ?? ((a: T, b: T) => a === b);

  const hasPendingEdits = ref(false);
  const isSaving = ref(false);
  const hasFailed = ref(false);

  const token = {};
  let debounceTimer: ReturnType<typeof setTimeout> | undefined;
  let maxWaitTimer: ReturnType<typeof setTimeout> | undefined;
  let running: Promise<boolean> | null = null;
  let isDiscarded = false;
  let flushRequested = false;
  let followUpDue = false;
  let hasReportedFailure = false;
  let lastSaved: { value: T } | undefined;

  const isBlocked = () =>
    options.canSave !== undefined && !toValue(options.canSave);

  const hasUnsavedChanges = computed(
    () => hasPendingEdits.value || isSaving.value,
  );

  const status = computed<AutosaveStatus>(() => {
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

  function syncPending() {
    trackPending(token, hasUnsavedChanges.value);
  }

  function reportFailure() {
    if (hasReportedFailure) {
      return;
    }
    hasReportedFailure = true;
    options.onFailed?.();
  }

  /** Sends one value. Resolves false when the save failed. */
  async function sendValue(value: T, isFlush: boolean): Promise<boolean> {
    isSaving.value = true;
    try {
      await options.save(value, { isFlush });
      lastSaved = { value };
      hasFailed.value = false;
      hasReportedFailure = false;
      return true;
    } catch {
      if (isDiscarded) {
        return false;
      }
      hasPendingEdits.value = true;
      hasFailed.value = true;
      reportFailure();
      return false;
    } finally {
      isSaving.value = false;
    }
  }

  async function runSaves(startsAsFlush: boolean): Promise<boolean> {
    let isFlush = startsAsFlush;
    while (hasPendingEdits.value && !isDiscarded) {
      if (isBlocked()) {
        return false;
      }
      clearTimers();
      flushRequested = false;
      followUpDue = false;
      hasPendingEdits.value = false;
      const value = options.getValue();
      if (lastSaved && isEqual(value, lastSaved.value)) {
        continue;
      }
      const isSaved = await sendValue(value, isFlush);
      syncPending();
      if (!isSaved) {
        return false;
      }
      const startsFollowUpNow = flushRequested || followUpDue;
      if (!startsFollowUpNow) {
        return true;
      }
      isFlush = flushRequested;
    }
    return true;
  }

  function startSaves(isFlush: boolean): Promise<boolean> {
    running = runSaves(isFlush).finally(() => {
      running = null;
      syncPending();
    });
    return running;
  }

  function saveNow(): Promise<boolean> {
    clearTimers();
    if (isDiscarded) {
      return Promise.resolve(true);
    }
    if (running) {
      flushRequested = hasPendingEdits.value;
      return running;
    }
    if (!hasPendingEdits.value) {
      return Promise.resolve(true);
    }
    return startSaves(true);
  }

  function saveAfterPause() {
    if (running) {
      followUpDue = true;
      clearTimers();
      return;
    }
    void startSaves(false);
  }

  function markChanged() {
    if (isDiscarded) {
      return;
    }
    hasPendingEdits.value = true;
    hasFailed.value = false;
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(saveAfterPause, delayMs);
    maxWaitTimer ??= setTimeout(saveAfterPause, maxWaitMs);
    syncPending();
  }

  function discard() {
    isDiscarded = true;
    clearTimers();
    flushRequested = false;
    followUpDue = false;
    hasPendingEdits.value = false;
    hasFailed.value = false;
    syncPending();
  }

  return { status, hasUnsavedChanges, markChanged, saveNow, discard };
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
