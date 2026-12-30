import { computed, ref, type ComputedRef, type Ref } from 'vue';
import type {
  AutosaveSaveContext,
  SaveRejection,
} from '~/composables/autosave/autosave-queue';
import {
  createKeyedAutosave,
  type KeyedAutosave,
  type KeyedAutosaveOptions,
  type TextBase,
  type TextConflict,
} from '~/composables/autosave/keyed-autosave';
import { getProblemType, parseProblem } from '~/lib/api-error';

export interface VersionedAutosaveOptions extends Omit<
  KeyedAutosaveOptions<string>,
  'save' | 'classifyRejection' | 'getTextBase'
> {
  /** Undefined while unknown. */
  baseVersion: number | undefined;
  /** Resolves to the version now stored. */
  save: (
    value: string,
    expectedVersion: number | undefined,
    context: AutosaveSaveContext,
  ) => Promise<number | undefined>;
}

export interface VersionedAutosave extends KeyedAutosave<string> {
  conflict: ComputedRef<TextConflict | undefined>;
  isKeepingMine: Ref<boolean>;
  keepMine: () => Promise<void>;
  loadCurrent: () => TextConflict | undefined;
  /** True when the editor must show it now. */
  acceptStored: (text: string, version: number | undefined) => boolean;
}

export function readEditConflict(error: unknown): TextConflict | undefined {
  if (getProblemType(error) !== 'edit-conflict') {
    return undefined;
  }
  return parseProblem(error)?.current;
}

/** The version belongs to the editor's text, not to any cache. */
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
