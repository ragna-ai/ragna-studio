/**
 * Resolves once no confirm dialog is left. A closing dialog keeps the focus until its
 * exit animation has ended, then hands it back, so focus moved earlier gets lost.
 */
export async function untilAlertDialogClosed(): Promise<void> {
  while (document.querySelector('[role="alertdialog"]')) {
    await new Promise((resolve) => requestAnimationFrame(resolve));
  }
  // The dialog hands the focus back in a timeout of its own.
  await new Promise((resolve) => setTimeout(resolve));
}
