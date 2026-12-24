import type { Ref, ShallowRef } from 'vue';

export interface InlineEditOptions {
  /** The editor; a click outside it commits. */
  editorRef: Readonly<ShallowRef<HTMLElement | null>>;
  /** Called by `commit()` while the editor is open. It decides whether to close. */
  submit: () => void;
  onEscape?: () => void;
}

export interface InlineEdit {
  isEditing: Readonly<Ref<boolean>>;
  /** Opens after the next tick, so the value set before is in the editor when it mounts. */
  open: () => Promise<void>;
  close: () => void;
  commit: () => void;
}

/** Open, commit and cancel of a click-to-edit field. */
export function useInlineEdit({
  editorRef,
  submit,
  onEscape,
}: InlineEditOptions): InlineEdit {
  const isEditing = ref(false);

  async function open() {
    await nextTick();
    isEditing.value = true;
  }

  function close() {
    isEditing.value = false;
  }

  // Commits on an outside click, not just on blur: autofocus can lose the race with a fast
  // outside click, which would leave the input focused but never blurred. The guard skips
  // the second submit that fires when the field was already closed.
  function commit() {
    if (!isEditing.value) return;
    submit();
  }

  onClickOutside(editorRef, commit);

  // A global listener, so Escape cancels even if focus never made it into the input.
  onKeyStroke('Escape', (event) => {
    if (!isEditing.value) return;
    event.preventDefault();
    close();
    onEscape?.();
  });

  return { isEditing, open, close, commit };
}
