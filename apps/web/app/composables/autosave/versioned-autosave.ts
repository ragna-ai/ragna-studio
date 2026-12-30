import { computed, ref } from 'vue';
import type { ComputedRef, Ref } from 'vue';
import type {
  AutosaveSaveContext,
  SaveRejection,
} from '~/composables/autosave/autosave-queue';
import { createKeyedAutosave } from '~/composables/autosave/keyed-autosave';
import type {
  KeyedAutosave,
  KeyedAutosaveOptions,
  TextBase,
  TextConflict,
} from '~/composables/autosave/keyed-autosave';
import { getProblemType, parseProblem } from '~/lib/api-error';

export interface VersionedAutosaveOptions extends Omit<
  KeyedAutosaveOptions<string>,
  'save' | 'classifyRejection' | 'getTextBase'
> {
  /** The version of the text the editor starts with. Undefined while unknown. */
  baseVersion: number | undefined;
  /** Sends the text with the version it is based on. Resolves to the version now stored. */
  save: (
    value: string,
    expectedVersion: number | undefined,
    context: AutosaveSaveContext,
  ) => Promise<number | undefined>;
}

export interface VersionedAutosave extends KeyedAutosave<string> {
  /** Set while the user has to choose between their text and the stored one. */
  conflict: ComputedRef<TextConflict | undefined>;
  isKeepingMine: Ref<boolean>;
  /** Saves the user's text over the version the conflict reported. */
  keepMine: () => Promise<void>;
  /** Gives up the user's text. Returns the stored one for the editor to show. */
  loadCurrent: () => TextConflict | undefined;
  /**
   * Takes over newer stored text, unless there are unsaved edits. True when the editor must
   * show it now.
   */
  acceptStored: (text: string, version: number | undefined) => boolean;
}

/** The stored text of an `edit-conflict` answer, undefined for every other error. */
export function readEditConflict(error: unknown): TextConflict | undefined {
  if (getProblemType(error) !== 'edit-conflict') {
    return undefined;
  }
  return parseProblem(error)?.current;
}

/**
 * A keyed autosave of a text with a version, so it never replaces stored text the user has not
 * seen. The version belongs to the text in the editor, not to any cache.
 */
export function createVersionedAutosave({
  baseVersion,
  save,
  ...options
}: VersionedAutosaveOptions): VersionedAutosave {
  let textBase: TextBase;
  const isKeepingMine = ref(false);

  function classifyRejection(
    error: unknown,
    latestText: string,
  ): SaveRejection {
    const conflict = readEditConflict(error);
    if (!conflict) {
      return 'failed';
    }
    if (conflict.text === latestText) {
      textBase.version.value = conflict.version;
      textBase.conflict.value = undefined;
      return 'saved';
    }
    textBase.conflict.value = conflict;
    return 'conflict';
  }

  const autosave = createKeyedAutosave<string>({
    ...options,
    classifyRejection,
    getTextBase: () => textBase,
    save: async (value, context) => {
      const version = await save(value, textBase.version.value, context);
      textBase.version.value = version ?? textBase.version.value;
      textBase.conflict.value = undefined;
    },
  });
  textBase = autosave.restoredTextBase ?? {
    version: ref(baseVersion),
    conflict: ref(),
  };

  const conflict = computed(() =>
    autosave.status.value === 'conflict' ? textBase.conflict.value : undefined,
  );

  async function keepMine() {
    const open = conflict.value;
    if (!open?.isReplaceable) {
      return;
    }
    textBase.version.value = open.version;
    isKeepingMine.value = true;
    try {
      await autosave.sendOverConflict();
    } finally {
      isKeepingMine.value = false;
    }
  }

  function loadCurrent(): TextConflict | undefined {
    const open = conflict.value;
    if (!open) {
      return undefined;
    }
    textBase.version.value = open.version;
    textBase.conflict.value = undefined;
    autosave.adoptStored(open.text);
    return open;
  }

  function acceptStored(text: string, version: number | undefined): boolean {
    if (autosave.hasUnsavedChanges.value) {
      return false;
    }
    const base = textBase.version.value;
    const isNewer =
      base === undefined || (version !== undefined && version > base);
    if (!isNewer) {
      return false;
    }
    textBase.version.value = version;
    autosave.adoptStored(text);
    return true;
  }

  return {
    ...autosave,
    conflict,
    isKeepingMine,
    keepMine,
    loadCurrent,
    acceptStored,
  };
}
