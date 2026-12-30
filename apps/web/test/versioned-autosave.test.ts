import { problemTypeUri } from '@repo/api-errors';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AUTOSAVE_DEBOUNCE_MS,
  AUTOSAVE_MAX_WAIT_MS,
} from '~/composables/autosave/autosave-queue';
import {
  createKeyedAutosave,
  defineAutosaveKeys,
  discardAllAutosaves,
} from '~/composables/autosave/keyed-autosave';
import type { AutosaveKey } from '~/composables/autosave/keyed-autosave';
import { createVersionedAutosave } from '~/composables/autosave/versioned-autosave';
import type { VersionedAutosaveOptions } from '~/composables/autosave/versioned-autosave';

interface SentSave {
  value: string;
  expectedVersion: number | undefined;
}

function editConflict(text: string, version: number, isReplaceable = true) {
  return {
    status: 409,
    data: {
      type: problemTypeUri('edit-conflict'),
      title: 'Text was changed elsewhere',
      status: 409,
      current: { field: 'content', text, version, isReplaceable },
    },
  };
}

/** A save the test answers by hand, in the order the saves started. */
function controlledSave() {
  const sent: SentSave[] = [];
  const pending: Array<{
    resolve: (version: number) => void;
    reject: (error: unknown) => void;
  }> = [];
  const save = (value: string, expectedVersion: number | undefined) =>
    new Promise<number>((resolve, reject) => {
      sent.push({ value, expectedVersion });
      pending.push({ resolve, reject });
    });
  return {
    sent,
    save,
    succeed: async (version: number) => {
      pending.shift()?.resolve(version);
      await vi.advanceTimersByTimeAsync(0);
    },
    fail: async (error: unknown) => {
      pending.shift()?.reject(error);
      await vi.advanceTimersByTimeAsync(0);
    },
  };
}

const testKeys = defineAutosaveKeys<string>('versioned');

let keyCount = 0;
let key: AutosaveKey<string>;
let messages: string[];

function createAutosave(
  api: ReturnType<typeof controlledSave>,
  content: { value: string },
  extra: Partial<VersionedAutosaveOptions> = {},
) {
  return createVersionedAutosave({
    autosaveKey: key,
    baseVersion: 1,
    getValue: () => content.value,
    save: api.save,
    showRetryMessage: () => {
      messages.push('retry');
      return () => {};
    },
    showConflictMessage: () => {
      messages.push('conflict');
      return () => {};
    },
    ...extra,
  });
}

/** Edits, saves and answers with a conflict. */
async function createConflicted(
  api: ReturnType<typeof controlledSave>,
  content: { value: string },
  extra: Partial<VersionedAutosaveOptions> = {},
) {
  const autosave = createAutosave(api, content, extra);
  autosave.markChanged();
  void autosave.saveNow();
  await api.fail(editConflict('theirs', 2));
  return autosave;
}

beforeEach(() => {
  vi.useFakeTimers();
  keyCount += 1;
  key = testKeys(`record-${keyCount}`);
  messages = [];
});

afterEach(() => {
  discardAllAutosaves();
  vi.useRealTimers();
});

describe('a rejected save', () => {
  it('stops all sending until the user decides', async () => {
    const api = controlledSave();
    const content = { value: 'mine' };
    const autosave = await createConflicted(api, content);

    content.value = 'mine, typed on';
    autosave.markChanged();
    await vi.advanceTimersByTimeAsync(AUTOSAVE_MAX_WAIT_MS * 2);
    const isSavedNow = await autosave.saveNow();
    const areEditsSaved = await autosave.saveEdits();

    expect(autosave.status.value).toBe('conflict');
    expect(autosave.conflict.value?.text).toBe('theirs');
    expect(isSavedNow).toBe(false);
    expect(areEditsSaved).toBe(false);
    expect(autosave.hasUnsavedChanges.value).toBe(true);
    expect(api.sent).toHaveLength(1);
  });

  it('sends nothing when the component goes, and reports the conflict', async () => {
    const api = controlledSave();
    const autosave = await createConflicted(api, { value: 'mine' });

    autosave.leaveBehind();
    await vi.advanceTimersByTimeAsync(AUTOSAVE_MAX_WAIT_MS);

    expect(api.sent).toHaveLength(1);
    expect(messages).toEqual(['conflict']);
  });

  it('is no conflict when the stored text is the user’s text', async () => {
    const api = controlledSave();
    const content = { value: 'mine' };
    const autosave = createAutosave(api, content);
    autosave.markChanged();
    const saved = autosave.saveNow();
    content.value = 'theirs';
    autosave.markChanged();
    await api.fail(editConflict('theirs', 4));

    expect(await saved).toBe(true);
    expect(autosave.status.value).toBe('saved');
    expect(autosave.conflict.value).toBeUndefined();
    content.value = 'theirs and more';
    autosave.markChanged();
    void autosave.saveNow();
    expect(api.sent.at(-1)?.expectedVersion).toBe(4);
  });

  it('stays a failed save for every other error', async () => {
    const api = controlledSave();
    const autosave = createAutosave(api, { value: 'mine' });
    autosave.markChanged();
    void autosave.saveNow();
    await api.fail({ status: 409 });

    expect(autosave.status.value).toBe('failed');
    expect(autosave.conflict.value).toBeUndefined();
  });

  it('stays a failed save for a form without a version', async () => {
    const api = controlledSave();
    const autosave = createKeyedAutosave<string>({
      autosaveKey: key,
      getValue: () => 'mine',
      save: (value) => api.save(value, undefined),
      showRetryMessage: () => () => {},
    });
    autosave.markChanged();
    void autosave.saveNow();
    await api.fail(editConflict('theirs', 2));

    expect(autosave.status.value).toBe('failed');
  });
});

describe('keeping the user’s text', () => {
  it('sends the newest text on the version of the conflict', async () => {
    const api = controlledSave();
    const content = { value: 'mine' };
    const autosave = await createConflicted(api, content);
    content.value = 'mine, typed on';
    autosave.markChanged();

    void autosave.keepMine();
    expect(autosave.isKeepingMine.value).toBe(true);
    await api.succeed(3);

    expect(api.sent.at(-1)).toEqual({
      value: 'mine, typed on',
      expectedVersion: 2,
    });
    expect(autosave.status.value).toBe('saved');
    expect(autosave.conflict.value).toBeUndefined();
    expect(autosave.isKeepingMine.value).toBe(false);
  });

  it('saves edits made while it was sending, on the new version', async () => {
    const api = controlledSave();
    const content = { value: 'mine' };
    const autosave = await createConflicted(api, content);

    void autosave.keepMine();
    content.value = 'typed while keeping';
    autosave.markChanged();
    await api.succeed(3);
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS);

    expect(api.sent.at(-1)).toEqual({
      value: 'typed while keeping',
      expectedVersion: 3,
    });
  });

  it('asks again when the text changed elsewhere again', async () => {
    const api = controlledSave();
    const autosave = await createConflicted(api, { value: 'mine' });

    void autosave.keepMine();
    await api.fail(editConflict('theirs again', 5));

    expect(autosave.status.value).toBe('conflict');
    expect(autosave.conflict.value?.text).toBe('theirs again');
    void autosave.keepMine();
    expect(api.sent.at(-1)?.expectedVersion).toBe(5);
  });

  it('keeps the conflict when the save fails for another reason', async () => {
    const api = controlledSave();
    const onFailed = vi.fn();
    const autosave = await createConflicted(
      api,
      { value: 'mine' },
      { onFailed },
    );

    void autosave.keepMine();
    await api.fail(new Error('offline'));

    expect(autosave.status.value).toBe('conflict');
    expect(autosave.conflict.value?.text).toBe('theirs');
    expect(onFailed).toHaveBeenCalledTimes(2);
  });

  it('is not offered for a record that takes no edits', async () => {
    const api = controlledSave();
    const autosave = createAutosave(api, { value: 'mine' });
    autosave.markChanged();
    void autosave.saveNow();
    await api.fail(editConflict('published', 2, false));

    await autosave.keepMine();

    expect(api.sent).toHaveLength(1);
  });
});

describe('loading the new version', () => {
  it('takes the stored text and saves later edits on its version', async () => {
    const api = controlledSave();
    const content = { value: 'mine' };
    const autosave = await createConflicted(api, content);

    content.value = autosave.loadCurrent()?.text ?? '';

    expect(content.value).toBe('theirs');
    expect(autosave.status.value).toBe('saved');
    expect(autosave.hasUnsavedChanges.value).toBe(false);
    content.value = 'theirs and mine';
    autosave.markChanged();
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS);
    expect(api.sent.at(-1)?.expectedVersion).toBe(2);
  });
});

describe('the base version', () => {
  it('is the one a running save returned for its follow-up', async () => {
    const api = controlledSave();
    const content = { value: 'first' };
    const autosave = createAutosave(api, content);
    autosave.markChanged();
    void autosave.saveNow();
    content.value = 'second';
    autosave.markChanged();
    void autosave.saveNow();

    await api.succeed(2);

    expect(api.sent.map((save) => save.expectedVersion)).toEqual([1, 2]);
  });

  it('takes newer stored text only without unsaved edits', async () => {
    const api = controlledSave();
    const content = { value: 'mine' };
    const autosave = createAutosave(api, content);

    expect(autosave.acceptStored('same', 1)).toBe(false);
    expect(autosave.acceptStored('newer', 2)).toBe(true);
    autosave.markChanged();
    expect(autosave.acceptStored('newest', 3)).toBe(false);
    void autosave.saveNow();

    expect(api.sent.at(-1)?.expectedVersion).toBe(2);
  });
});

describe('a form that takes unsaved text over', () => {
  it('shows the conflict at once, without sending', async () => {
    const api = controlledSave();
    const left = await createConflicted(api, { value: 'mine' });
    left.leaveBehind();

    const reopened = createAutosave(api, { value: 'mine' }, { baseVersion: 9 });
    await vi.advanceTimersByTimeAsync(AUTOSAVE_MAX_WAIT_MS);

    expect(reopened.restoredValue).toBe('mine');
    expect(reopened.status.value).toBe('conflict');
    expect(reopened.conflict.value?.text).toBe('theirs');
    expect(api.sent).toHaveLength(1);
    void reopened.keepMine();
    expect(api.sent.at(-1)?.expectedVersion).toBe(2);
  });

  it('keeps the version the unsaved text was written on', async () => {
    const api = controlledSave();
    const left = createAutosave(api, { value: 'mine' });
    left.markChanged();
    left.leaveBehind();
    await api.fail(new Error('offline'));

    const reopened = createAutosave(api, { value: 'mine' }, { baseVersion: 9 });
    void reopened.saveNow();
    await vi.advanceTimersByTimeAsync(0);

    expect(api.sent.at(-1)?.expectedVersion).toBe(1);
  });

  it('takes the version a send still under way returns', async () => {
    const api = controlledSave();
    const left = createAutosave(api, { value: 'mine' });
    left.markChanged();
    left.leaveBehind();
    const content = { value: 'mine' };
    const reopened = createAutosave(api, content);

    await api.succeed(2);
    content.value = 'mine and more';
    reopened.markChanged();
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS);

    expect(api.sent.at(-1)?.expectedVersion).toBe(2);
  });

  it('gets the conflict of a send still under way', async () => {
    const api = controlledSave();
    const left = createAutosave(api, { value: 'mine' });
    left.markChanged();
    left.leaveBehind();
    const reopened = createAutosave(api, { value: 'mine' });

    await api.fail(editConflict('theirs', 2));

    expect(reopened.status.value).toBe('conflict');
    expect(reopened.conflict.value?.text).toBe('theirs');
    expect(messages).toEqual([]);
  });
});
