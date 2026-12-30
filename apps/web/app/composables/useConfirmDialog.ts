export interface ConfirmDialogOptions {
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'default' | 'destructive';
}

interface ConfirmDialogState {
  open: boolean;
  openCount: number;
  options: ConfirmDialogOptions;
  resolve: ((value: boolean) => void) | null;
}

const state = ref<ConfirmDialogState>({
  open: false,
  openCount: 0,
  options: { title: '' },
  resolve: null,
});

// Held until the exit animation ends.
let isHoldingFocus = false;
let closeWaiters: (() => void)[] = [];

export function useConfirmDialog() {
  function confirm(options: ConfirmDialogOptions): Promise<boolean> {
    return new Promise((resolve) => {
      isHoldingFocus = true;
      state.value = {
        open: true,
        openCount: state.value.openCount + 1,
        options,
        resolve,
      };
    });
  }

  function onConfirm() {
    state.value.resolve?.(true);
    state.value.resolve = null;
    state.value.open = false;
  }

  function onCancel() {
    state.value.resolve?.(false);
    state.value.resolve = null;
    state.value.open = false;
  }

  /** A caller that moves the focus after this wins over the dialog handing it back to the trigger. */
  function whenClosed(): Promise<void> {
    if (!isHoldingFocus) return Promise.resolve();
    return new Promise((resolve) => closeWaiters.push(resolve));
  }

  function onClosed() {
    // A second `confirm()` reopens the dialog while the replaced one closes.
    if (state.value.open) return;
    isHoldingFocus = false;
    closeWaiters.forEach((resolve) => resolve());
    closeWaiters = [];
  }

  return { state, confirm, whenClosed, onConfirm, onCancel, onClosed };
}
