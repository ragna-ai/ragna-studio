import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import {
  createKeyedAutosave,
  defineAutosaveKeys,
  discardAllAutosaves,
} from '~/composables/autosave/keyed-autosave';
import type {
  AutosaveKey,
  KeyedAutosaveOptions,
  RetryMessageActions,
} from '~/composables/autosave/keyed-autosave';

interface ShownMessage extends RetryMessageActions {
  itemName: string | undefined;
  isOpen: boolean;
}

/** Saves a test left running. Finished after it, or they would hold the tab warning on. */
const unfinished: Array<() => void> = [];

/** A save the test finishes by hand, in the order the saves started. */
function controlledSave() {
  const sent: string[] = [];
  const pending: Array<{ resolve: () => void; reject: () => void }> = [];
  const save = (value: string) =>
    new Promise<void>((resolve, reject) => {
      sent.push(value);
      unfinished.push(resolve);
      pending.push({ resolve, reject: () => reject(new Error('failed')) });
    });
  const finish = async (outcome: 'resolve' | 'reject') => {
    pending.shift()?.[outcome]();
    await vi.advanceTimersByTimeAsync(0);
  };
  return {
    sent,
    save,
    succeed: () => finish('resolve'),
    fail: () => finish('reject'),
  };
}

const testKeys = defineAutosaveKeys<string>('test');

let keyCount = 0;
let key: AutosaveKey<string>;
let messages: ShownMessage[];
let warn: (() => boolean) | undefined;

const openMessages = () => messages.filter((message) => message.isOpen);

function createAutosave(
  save: (value: string) => Promise<unknown>,
  content: { value: string },
  extra: Partial<KeyedAutosaveOptions<string>> = {},
) {
  return createKeyedAutosave<string>({
    autosaveKey: key,
    getValue: () => content.value,
    save,
    showRetryMessage: (_error, actions, itemName) => {
      const message = { ...actions, itemName, isOpen: true };
      messages.push(message);
      return () => {
        message.isOpen = false;
        // The real message also reports a removal from code as closed.
        actions.giveUp();
      };
    },
    ...extra,
  });
}

/** Edits, leaves the component and lets the save fail. */
async function leaveWithFailedSave(
  api: ReturnType<typeof controlledSave>,
  text: string,
  extra: Partial<KeyedAutosaveOptions<string>> = {},
) {
  const content = { value: text };
  const autosave = createAutosave(api.save, content, extra);
  autosave.markChanged();
  autosave.leaveBehind();
  content.value = 'read after leaving';
  await api.fail();
  return autosave;
}

/** One window for the file: the queues add their listener only when none is pending. */
beforeAll(() => {
  const listeners = new Set<(event: { preventDefault: () => void }) => void>();
  vi.stubGlobal('window', {
    addEventListener: (
      _type: string,
      listener: (event: { preventDefault: () => void }) => void,
    ) => listeners.add(listener),
    removeEventListener: (
      _type: string,
      listener: (event: { preventDefault: () => void }) => void,
    ) => listeners.delete(listener),
  });
  warn = () => {
    const preventDefault = vi.fn();
    listeners.forEach((listener) => listener({ preventDefault }));
    return preventDefault.mock.calls.length > 0;
  };
});

afterAll(() => {
  vi.unstubAllGlobals();
});

beforeEach(() => {
  vi.useFakeTimers();
  key = testKeys(`record-${(keyCount += 1)}`);
  messages = [];
});

afterEach(async () => {
  discardAllAutosaves();
  unfinished.splice(0).forEach((finish) => finish());
  await vi.advanceTimersByTimeAsync(0);
  vi.useRealTimers();
});

describe('autosave left behind by its component', () => {
  it('offers a retry that sends the text as it was when the component went', async () => {
    const api = controlledSave();
    await leaveWithFailedSave(api, 'as left');
    expect(openMessages()).toHaveLength(1);
    expect(warn?.()).toBe(true);

    messages[0]?.retry();
    await api.succeed();

    expect(api.sent).toEqual(['as left', 'as left']);
    expect(warn?.()).toBe(false);
  });

  it('offers the retry again each time it fails', async () => {
    const api = controlledSave();
    await leaveWithFailedSave(api, 'as left');

    messages[0]?.retry();
    await api.fail();

    expect(messages).toHaveLength(2);
    expect(warn?.()).toBe(true);
  });

  it('retries the newest text when a save and its follow-up were running', async () => {
    const api = controlledSave();
    const content = { value: 'first' };
    const autosave = createAutosave(api.save, content);
    autosave.markChanged();
    void autosave.saveNow();
    content.value = 'second';
    autosave.markChanged();
    autosave.leaveBehind();
    content.value = 'read after leaving';
    await api.fail();

    messages[0]?.retry();
    await api.succeed();

    expect(api.sent).toEqual(['first', 'second']);
  });

  it('drops the text when the message is closed', async () => {
    const api = controlledSave();
    const onLeaveWithoutSaving = vi.fn();
    await leaveWithFailedSave(api, 'as left', { onLeaveWithoutSaving });

    messages[0]?.giveUp();

    expect(onLeaveWithoutSaving).toHaveBeenCalledOnce();
    expect(warn?.()).toBe(false);
  });

  it('closes the message once a page that was already open saves the record', async () => {
    const api = controlledSave();
    const onLeaveWithoutSaving = vi.fn();
    const open = createAutosave(api.save, { value: 'newer' });
    await leaveWithFailedSave(api, 'older', { onLeaveWithoutSaving });

    open.markChanged();
    void open.saveNow();
    await api.succeed();

    expect(openMessages()).toHaveLength(0);
    expect(onLeaveWithoutSaving).not.toHaveBeenCalled();
    expect(warn?.()).toBe(false);
  });

  it('never sends the older text after newer text', async () => {
    const api = controlledSave();
    const open = createAutosave(api.save, { value: 'newer' });
    await leaveWithFailedSave(api, 'older');
    open.markChanged();
    void open.saveNow();

    messages[0]?.retry();
    await api.succeed();

    expect(api.sent).toEqual(['older', 'newer']);
  });

  it('holds newer text back until a running retry has finished', async () => {
    const api = controlledSave();
    const open = createAutosave(api.save, { value: 'newer' });
    await leaveWithFailedSave(api, 'older');
    messages[0]?.retry();
    open.markChanged();
    void open.saveNow();
    await vi.advanceTimersByTimeAsync(0);
    expect(api.sent).toEqual(['older', 'older']);

    await api.fail();

    expect(api.sent).toEqual(['older', 'older', 'newer']);
  });

  it('keeps only the latest of two left behind', async () => {
    const api = controlledSave();
    await leaveWithFailedSave(api, 'older');
    const onLeaveWithoutSaving = vi.fn();

    await leaveWithFailedSave(api, 'newer', { onLeaveWithoutSaving });

    expect(openMessages()).toHaveLength(1);
    expect(onLeaveWithoutSaving).not.toHaveBeenCalled();
    openMessages()[0]?.retry();
    await api.succeed();
    expect(api.sent.at(-1)).toBe('newer');
    expect(warn?.()).toBe(false);
  });

  it('names the item as it was when the component went', async () => {
    const api = controlledSave();
    await leaveWithFailedSave(api, 'as left', { getItemName: () => 'Notes' });

    expect(messages[0]?.itemName).toBe('Notes');
  });

  it('drops text that can never be saved', async () => {
    const api = controlledSave();
    const autosave = createAutosave(
      api.save,
      { value: 'too long' },
      { canSave: false },
    );
    autosave.markChanged();

    autosave.leaveBehind();
    await vi.advanceTimersByTimeAsync(0);

    expect(api.sent).toEqual([]);
    expect(messages).toHaveLength(0);
    expect(warn?.()).toBe(false);
  });
});

describe('a form opening on text that was left behind', () => {
  it('takes it over as not saved and closes the message', async () => {
    const api = controlledSave();
    const onLeaveWithoutSaving = vi.fn();
    await leaveWithFailedSave(api, 'as left', { onLeaveWithoutSaving });

    const reopened = createAutosave(api.save, { value: 'from the server' });

    expect(reopened.restoredValue).toBe('as left');
    expect(reopened.status.value).toBe('failed');
    expect(openMessages()).toHaveLength(0);
    expect(onLeaveWithoutSaving).not.toHaveBeenCalled();
    expect(warn?.()).toBe(true);
  });

  it('sends nothing for untouched text until the user retries', async () => {
    const api = controlledSave();
    await leaveWithFailedSave(api, 'as left');
    const reopened = createAutosave(api.save, { value: 'from the server' });

    // What a hidden tab, a blur and leaving ask for.
    void reopened.saveEdits();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(api.sent).toEqual(['as left']);

    void reopened.saveNow();
    await api.succeed();

    expect(api.sent).toEqual(['as left', 'as left']);
    expect(reopened.status.value).toBe('saved');
    expect(warn?.()).toBe(false);
  });

  it('offers the retry again when the form goes untouched', async () => {
    const api = controlledSave();
    await leaveWithFailedSave(api, 'as left');
    const reopened = createAutosave(api.save, { value: 'from the server' });

    reopened.leaveBehind();
    await vi.advanceTimersByTimeAsync(0);

    expect(api.sent).toEqual(['as left']);
    expect(openMessages()).toHaveLength(1);
    expect(warn?.()).toBe(true);
  });

  it.each(['succeed', 'fail'] as const)(
    'follows a retry that is still running: %s',
    async (outcome) => {
      const api = controlledSave();
      await leaveWithFailedSave(api, 'as left');
      messages[0]?.retry();
      await vi.advanceTimersByTimeAsync(0);

      const reopened = createAutosave(api.save, { value: 'from the server' });
      expect(reopened.restoredValue).toBe('as left');
      expect(reopened.status.value).toBe('saving');
      await api[outcome]();

      expect(api.sent).toEqual(['as left', 'as left']);
      expect(reopened.status.value).toBe(
        outcome === 'succeed' ? 'saved' : 'failed',
      );
      expect(warn?.()).toBe(outcome === 'fail');
    },
  );

  it('drops everything on sign-out', async () => {
    const api = controlledSave();
    await leaveWithFailedSave(api, 'as left');
    const open = createAutosave(api.save, { value: 'typed' });
    open.markChanged();

    discardAllAutosaves();

    expect(warn?.()).toBe(false);
    expect(createAutosave(api.save, { value: '' }).restoredValue).toBe(
      undefined,
    );
  });
});
