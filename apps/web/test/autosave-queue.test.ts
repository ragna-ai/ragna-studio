import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ref } from 'vue';
import {
  shouldRetrySave,
  autosaveRetryDelay,
  createAutosaveQueue,
  isRetryableSaveError,
} from '~/composables/autosave/autosave-queue';
import type { AutosaveOptions } from '~/composables/autosave/autosave-queue';

interface ControlledSave {
  save: ReturnType<typeof vi.fn<(value: string) => Promise<unknown>>>;
  resolveNext: () => Promise<void>;
  rejectNext: () => Promise<void>;
}

/** A save the test finishes by hand. */
function controlledSave(): ControlledSave {
  const pending: Array<{
    resolve: () => void;
    reject: (error: Error) => void;
  }> = [];
  const save = vi.fn(
    (_value: string) =>
      new Promise<unknown>((resolve, reject) => {
        pending.push({ resolve: () => resolve(undefined), reject });
      }),
  );
  return {
    save,
    resolveNext: async () => {
      pending.shift()?.resolve();
      await vi.advanceTimersByTimeAsync(0);
    },
    rejectNext: async () => {
      pending.shift()?.reject(new Error('save failed'));
      await vi.advanceTimersByTimeAsync(0);
    },
  };
}

function createQueue(
  save: ControlledSave['save'],
  content = { value: 'a' },
  extra: Partial<AutosaveOptions<string>> = {},
) {
  return createAutosaveQueue({
    getValue: () => content.value,
    save,
    debounceMs: 2000,
    maxWaitMs: 10_000,
    ...extra,
  });
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('autosave queue', () => {
  it('saves after a pause and then shows saved', async () => {
    const { save, resolveNext } = controlledSave();
    const queue = createQueue(save);

    queue.markChanged();
    await vi.advanceTimersByTimeAsync(1999);
    expect(save).not.toHaveBeenCalled();
    expect(queue.status.value).toBe('saving');

    await vi.advanceTimersByTimeAsync(1);
    expect(save).toHaveBeenCalledTimes(1);

    await resolveNext();
    expect(queue.status.value).toBe('saved');
  });

  it('saves without a pause once the longest wait has passed', async () => {
    const { save } = controlledSave();
    const queue = createQueue(save);

    for (let elapsed = 0; elapsed < 9000; elapsed += 1000) {
      queue.markChanged();
      await vi.advanceTimersByTimeAsync(1000);
    }
    expect(save).not.toHaveBeenCalled();

    queue.markChanged();
    await vi.advanceTimersByTimeAsync(1000);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('starts no second save while one runs, then sends the newest content', async () => {
    const { save, resolveNext } = controlledSave();
    const content = { value: 'first' };
    const queue = createQueue(save, content);

    queue.markChanged();
    await vi.advanceTimersByTimeAsync(2000);
    expect(save).toHaveBeenLastCalledWith('first', { trigger: 'pause' });

    content.value = 'second';
    queue.markChanged();
    content.value = 'third';
    queue.markChanged();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(save).toHaveBeenCalledTimes(1);

    await resolveNext();
    expect(save).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenLastCalledWith('third', { trigger: 'pause' });
  });

  it('lets the timers decide when the follow-up starts after a save', async () => {
    const { save, resolveNext } = controlledSave();
    const content = { value: 'a' };
    const queue = createQueue(save, content);

    queue.markChanged();
    await vi.advanceTimersByTimeAsync(2000);
    content.value = 'b';
    queue.markChanged();
    await resolveNext();
    expect(save).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(2000);
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('starts the follow-up at once when saveNow is called during a save', async () => {
    const { save, resolveNext } = controlledSave();
    const content = { value: 'first' };
    const queue = createQueue(save, content);

    queue.markChanged();
    await vi.advanceTimersByTimeAsync(2000);
    content.value = 'second';
    queue.markChanged();
    const flushed = vi.fn();
    void queue.saveNow().then(flushed);

    await resolveNext();
    expect(save).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenLastCalledWith('second', { trigger: 'now' });
    expect(flushed).not.toHaveBeenCalled();

    await resolveNext();
    expect(flushed).toHaveBeenCalledWith(true);
  });

  it('sends edits made during a save even when the content is gone by then', async () => {
    const { save, resolveNext } = controlledSave();
    const content = { value: 'a' };
    let isGone = false;
    const queue = createQueue(save, content, {
      getValue: () => {
        if (isGone) {
          throw new Error('Editor instance is not available');
        }
        return content.value;
      },
    });

    queue.markChanged();
    await vi.advanceTimersByTimeAsync(2000);
    content.value = 'b';
    queue.markChanged();
    const saved = queue.saveNow();
    isGone = true;
    await resolveNext();
    expect(save).toHaveBeenLastCalledWith('b', { trigger: 'now' });

    await resolveNext();
    await expect(saved).resolves.toBe(true);
  });

  it('sends edits made after saveNow instead of the content read by it', async () => {
    const { save, resolveNext } = controlledSave();
    const content = { value: 'a' };
    const queue = createQueue(save, content);

    queue.markChanged();
    await vi.advanceTimersByTimeAsync(2000);
    content.value = 'b';
    queue.markChanged();
    void queue.saveNow();
    content.value = 'c';
    queue.markChanged();
    await resolveNext();

    expect(save).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenLastCalledWith('c', { trigger: 'now' });
  });

  it('drops waiting edits instead of saving a discarded record', async () => {
    const { save } = controlledSave();
    let isRecordDiscarded = false;
    const queue = createQueue(save, undefined, {
      isRecordDiscarded: () => isRecordDiscarded,
    });

    queue.markChanged();
    isRecordDiscarded = true;

    await expect(queue.saveNow()).resolves.toBe(true);
    expect(save).not.toHaveBeenCalled();
    expect(queue.hasUnsavedChanges.value).toBe(false);
  });

  it('reports no failure for a save that was rejected after a discard', async () => {
    const { save, rejectNext } = controlledSave();
    const onFailed = vi.fn();
    let isRecordDiscarded = false;
    const queue = createQueue(save, undefined, {
      onFailed,
      isRecordDiscarded: () => isRecordDiscarded,
    });

    queue.markChanged();
    await vi.advanceTimersByTimeAsync(2000);
    isRecordDiscarded = true;
    await rejectNext();

    expect(onFailed).not.toHaveBeenCalled();
    expect(queue.hasUnsavedChanges.value).toBe(false);
  });

  it('tells the save whether it is a flush', async () => {
    const { save, resolveNext } = controlledSave();
    const content = { value: 'a' };
    const queue = createQueue(save, content);

    queue.markChanged();
    await vi.advanceTimersByTimeAsync(2000);
    expect(save).toHaveBeenLastCalledWith('a', { trigger: 'pause' });
    await resolveNext();

    content.value = 'b';
    queue.markChanged();
    void queue.saveNow();
    expect(save).toHaveBeenLastCalledWith('b', { trigger: 'now' });
  });

  it('skips a save whose value equals the last saved one', async () => {
    const { save, resolveNext } = controlledSave();
    const queue = createQueue(save);

    queue.markChanged();
    await vi.advanceTimersByTimeAsync(2000);
    await resolveNext();

    queue.markChanged();
    await vi.advanceTimersByTimeAsync(2000);

    expect(save).toHaveBeenCalledTimes(1);
    expect(queue.status.value).toBe('saved');
  });

  it('sends nothing after discardAndStop, even for edits that were waiting', async () => {
    const { save } = controlledSave();
    const queue = createQueue(save);

    queue.markChanged();
    queue.discardAndStop();
    await vi.advanceTimersByTimeAsync(10_000);
    queue.markChanged();
    await queue.saveNow();

    expect(save).not.toHaveBeenCalled();
    expect(queue.status.value).toBe('saved');
  });

  it('drops the follow-up when discarded during a save', async () => {
    const { save, resolveNext } = controlledSave();
    const queue = createQueue(save);

    queue.markChanged();
    await vi.advanceTimersByTimeAsync(2000);
    queue.markChanged();
    queue.discardAndStop();
    await resolveNext();
    await vi.advanceTimersByTimeAsync(10_000);

    expect(save).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['a network error', new Error('offline')],
    ['a rejected request', { status: 422 }],
  ])('hands %s to onFailed', async (_label, error) => {
    const onFailed = vi.fn();
    const queue = createQueue(
      vi.fn(() => Promise.reject(error)),
      { value: 'a' },
      { onFailed },
    );

    queue.markChanged();
    await vi.advanceTimersByTimeAsync(2000);

    expect(onFailed).toHaveBeenCalledExactlyOnceWith(error);
  });

  it('reports a failure once until a save succeeds', async () => {
    const { save, resolveNext, rejectNext } = controlledSave();
    const onFailed = vi.fn();
    const content = { value: 'a' };
    const queue = createQueue(save, content, { onFailed });

    queue.markChanged();
    await vi.advanceTimersByTimeAsync(2000);
    await rejectNext();
    queue.markChanged();
    await vi.advanceTimersByTimeAsync(2000);
    await rejectNext();
    expect(onFailed).toHaveBeenCalledTimes(1);

    const retry = queue.saveNow();
    await resolveNext();
    await retry;
    content.value = 'b';
    queue.markChanged();
    await vi.advanceTimersByTimeAsync(2000);
    await rejectNext();
    expect(onFailed).toHaveBeenCalledTimes(2);
  });

  it('keeps showing saving when a save finished but newer edits wait', async () => {
    const { save, resolveNext } = controlledSave();
    const content = { value: 'a' };
    const queue = createQueue(save, content);

    queue.markChanged();
    await vi.advanceTimersByTimeAsync(2000);
    content.value = 'b';
    queue.markChanged();
    await resolveNext();

    expect(queue.status.value).toBe('saving');
    await vi.advanceTimersByTimeAsync(2000);
    await resolveNext();
    expect(queue.status.value).toBe('saved');
  });

  it('shows failed when a save fails and saves again on saveNow', async () => {
    const { save, resolveNext, rejectNext } = controlledSave();
    const queue = createQueue(save);

    queue.markChanged();
    await vi.advanceTimersByTimeAsync(2000);
    await rejectNext();
    expect(queue.status.value).toBe('failed');
    expect(queue.hasUnsavedChanges.value).toBe(true);

    const retry = queue.saveNow();
    await resolveNext();
    expect(await retry).toBe(true);
    expect(queue.status.value).toBe('saved');
  });

  it('shows blocked and sends nothing while saving is not allowed', async () => {
    const { save } = controlledSave();
    const canSave = ref(false);
    const queue = createAutosaveQueue({
      getValue: () => 'a',
      save,
      canSave,
    });

    queue.markChanged();
    await vi.advanceTimersByTimeAsync(10_000);

    expect(save).not.toHaveBeenCalled();
    expect(queue.status.value).toBe('blocked');
    expect(await queue.saveNow()).toBe(false);
  });
});

describe('pending registry', () => {
  const addEventListener = vi.fn();
  const removeEventListener = vi.fn();
  let createFreshQueue: typeof createAutosaveQueue;

  // The registry is module state, so each test gets a fresh module.
  beforeEach(async () => {
    addEventListener.mockClear();
    removeEventListener.mockClear();
    vi.stubGlobal('window', { addEventListener, removeEventListener });
    vi.resetModules();
    ({ createAutosaveQueue: createFreshQueue } =
      await import('~/composables/autosave/autosave-queue'));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function queueFor(save: ControlledSave['save']) {
    return createFreshQueue({ getValue: () => 'a', save });
  }

  it('keeps one leave prompt while any queue has unsaved edits, even unmounted ones', async () => {
    const first = controlledSave();
    const second = controlledSave();
    const firstQueue = queueFor(first.save);
    const secondQueue = queueFor(second.save);

    firstQueue.markChanged();
    secondQueue.markChanged();
    expect(addEventListener).toHaveBeenCalledTimes(1);
    expect(addEventListener).toHaveBeenCalledWith(
      'beforeunload',
      expect.any(Function),
    );

    const flushed = firstQueue.saveNow();
    await first.resolveNext();
    await flushed;
    expect(removeEventListener).not.toHaveBeenCalled();

    secondQueue.discardAndStop();
    expect(removeEventListener).toHaveBeenCalledTimes(1);
  });

  it('asks nothing for a failed save whose record was discarded since', async () => {
    const { save, rejectNext } = controlledSave();
    let isRecordDiscarded = false;
    const queue = createFreshQueue({
      getValue: () => 'a',
      save,
      isRecordDiscarded: () => isRecordDiscarded,
    });

    queue.markChanged();
    await vi.advanceTimersByTimeAsync(2000);
    await rejectNext();
    const warn = addEventListener.mock.calls[0]?.[1];
    const event = { preventDefault: vi.fn() };
    warn(event);
    expect(event.preventDefault).toHaveBeenCalledTimes(1);

    isRecordDiscarded = true;
    warn(event);
    expect(event.preventDefault).toHaveBeenCalledTimes(1);
  });

  it('keeps the prompt while a save is in flight after the edits were sent', async () => {
    const { save, resolveNext } = controlledSave();
    const queue = queueFor(save);

    queue.markChanged();
    await vi.advanceTimersByTimeAsync(2000);
    expect(removeEventListener).not.toHaveBeenCalled();

    await resolveNext();
    expect(removeEventListener).toHaveBeenCalledTimes(1);
  });
});

describe('autosave retry rules', () => {
  it.each([
    ['a network error', new Error('fetch failed'), true],
    ['a server error', { status: 503 }, true],
    ['too many requests', { statusCode: 429 }, true],
    ['an invalid request', { status: 422 }, false],
    ['a conflict', { status: 409 }, false],
    ['a failed precondition', { status: 412 }, false],
  ])('treats %s as retryable: %s', (_name, error, expected) => {
    expect(isRetryableSaveError(error)).toBe(expected);
  });

  it('retries at most four times', () => {
    const retry = shouldRetrySave;
    const error = { status: 500 };
    expect(retry(3, error)).toBe(true);
    expect(retry(4, error)).toBe(false);
  });

  it('never retries an invalid request', () => {
    expect(shouldRetrySave(0, { status: 400 })).toBe(false);
  });

  it('doubles the delay from 2 s with up to a quarter of jitter', () => {
    [2000, 4000, 8000, 16_000].forEach((base, failureCount) => {
      const delay = autosaveRetryDelay(failureCount, { status: 500 });
      expect(delay).toBeGreaterThanOrEqual(base);
      expect(delay).toBeLessThanOrEqual(base * 1.25);
    });
  });

  it('ends the retries when Retry-After is longer than a minute', () => {
    const tooLong = {
      status: 429,
      response: { headers: new Headers({ 'retry-after': '61' }) },
    };
    const acceptable = {
      status: 429,
      response: { headers: new Headers({ 'retry-after': '60' }) },
    };
    expect(shouldRetrySave(0, tooLong)).toBe(false);
    expect(shouldRetrySave(0, acceptable)).toBe(true);
  });

  it('waits at least as long as Retry-After on too many requests', () => {
    const error = {
      status: 429,
      response: { headers: new Headers({ 'retry-after': '30' }) },
    };
    expect(autosaveRetryDelay(0, error)).toBeGreaterThanOrEqual(30_000);
  });
});
