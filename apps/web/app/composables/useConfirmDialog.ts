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

// From `confirm()` until the dialog has given up the focus, which is after its exit animation.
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

  /**
   * Resolves once no dialog holds the focus any more. A caller that moves the focus
   * right after this wins over the dialog handing it back to the trigger.
   */
  function whenClosed(): Promise<void> {
    if (!isHoldingFocus) return Promise.resolve();
    return new Promise((resolve) => closeWaiters.push(resolve));
  }

  function onClosed() {
    // A dialog that a second `confirm()` replaced closes while the new one is open.
    if (state.value.open) return;
    isHoldingFocus = false;
    closeWaiters.forEach((resolve) => resolve());
    closeWaiters = [];
  }

  return { state, confirm, whenClosed, onConfirm, onCancel, onClosed };
}
