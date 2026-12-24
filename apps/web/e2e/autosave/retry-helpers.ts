import type { Page } from '@playwright/test';

const SAVE_ERROR = 'Could not save your changes.';

export function errorMessage(page: Page) {
  // A clicked message stays in the page while it animates out.
  return page
    .locator('[data-sonner-toast][data-removed="false"]')
    .filter({ hasText: SAVE_ERROR });
}

export function retryButton(page: Page) {
  return errorMessage(page).getByRole('button', { name: 'Retry', exact: true });
}

export function closeButton(page: Page) {
  return errorMessage(page).getByRole('button', { name: 'Close' });
}

export function editor(page: Page) {
  return page.locator('[contenteditable="true"]').first();
}

/** True when closing the tab now would make the browser ask first. */
export function warnsBeforeClosing(page: Page) {
  return page.evaluate(
    () =>
      !window.dispatchEvent(new Event('beforeunload', { cancelable: true })),
  );
}

/** Holds the next save until the returned function rejects it. */
export async function failNextSaveLater(page: Page, pattern: string) {
  let isTaken = false;
  let reject = () => {};
  const gate = new Promise<void>((resolve) => {
    reject = resolve;
  });
  await page.route(pattern, async (route) => {
    if (route.request().method() !== 'PATCH' || isTaken) {
      return route.fallback();
    }
    isTaken = true;
    await gate;
    return route.fulfill({ status: 400 });
  });
  return reject;
}

export function savedResponse(page: Page) {
  return page.waitForResponse(
    (response) => response.request().method() === 'PATCH' && response.ok(),
  );
}
