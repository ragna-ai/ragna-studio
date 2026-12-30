import type { Ref, ShallowRef } from 'vue';

export interface InlineEditOptions {
  editorRef: Readonly<ShallowRef<HTMLElement | null>>;
  /** It decides whether to close. */
  submit: () => void;
  onEscape?: () => void;
}

export interface InlineEdit {
  isEditing: Readonly<Ref<boolean>>;
  /** Opens after the next tick, so the value set before is in the editor. */
  open: () => Promise<void>;
  close: () => void;
  commit: () => void;
}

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

  // Not just on blur: autofocus can lose the race with a fast outside click.
  function commit() {
    if (!isEditing.value) return;
    submit();
  }

  onClickOutside(editorRef, commit);

  // Global, so Escape cancels even if focus never reached the input.
  onKeyStroke('Escape', (event) => {
    if (!isEditing.value) return;
    event.preventDefault();
    close();
    onEscape?.();
  });

  return { isEditing, open, close, commit };
}
