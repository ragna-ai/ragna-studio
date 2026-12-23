import { expect } from '@playwright/test';
import { test } from '../fixtures';
import {
  AUTOSAVE_DELAY_MS,
  AUTOSAVE_MAX_WAIT_MS,
  holdSaves,
  rejectSaves,
  saveStatusButton,
  savePattern,
  seedDocument,
  stopRejectingSaves,
  trackSaves,
  typeInEditor,
  uniqueText,
} from './helpers';

const FAILED_SAVE_BUTTON = 'Not saved. Click to retry.';

test('stores the newest edit when a slow save is followed by more typing', async ({
  page,
  request,
}) => {
  const documentId = await seedDocument(request, uniqueText('Slow save'));
  const pattern = savePattern('document', documentId);
  const saves = trackSaves(page, pattern);
  const releaseFirstSave = await holdSaves(page, pattern, 1);
  await page.clock.install();
  await page.goto(`/document/${documentId}`);

  await typeInEditor(page, 'first');
  await page.clock.fastForward(AUTOSAVE_DELAY_MS);
  await expect.poll(() => saves.length).toBe(1);

  await page.keyboard.type(' second');
  await page.clock.fastForward(AUTOSAVE_DELAY_MS);
  expect(saves).toHaveLength(1);

  releaseFirstSave();
  await expect.poll(() => saves.length).toBe(2);
  await expect(saveStatusButton(page, 'Saved')).toBeVisible();

  await page.reload();
  await expect(page.getByText('first second')).toBeVisible();
});

test('saves by itself when the connection returns', async ({
  page,
  context,
  request,
}) => {
  const documentId = await seedDocument(request, uniqueText('Offline'));
  await page.clock.install();
  await page.goto(`/document/${documentId}`);
  await expect(saveStatusButton(page, 'Saved')).toBeVisible();

  await context.setOffline(true);
  await typeInEditor(page, 'typed offline');
  await page.clock.fastForward(AUTOSAVE_DELAY_MS);
  await expect(saveStatusButton(page, 'Saving...')).toBeVisible();

  await context.setOffline(false);
  await page.clock.fastForward(20_000);
  await expect(saveStatusButton(page, 'Saved')).toBeVisible();

  await page.reload();
  await expect(page.getByText('typed offline')).toBeVisible();
});

test('shows one error and saves again from the status button', async ({
  page,
  request,
}) => {
  const documentId = await seedDocument(request, uniqueText('Failing'));
  const pattern = savePattern('document', documentId);
  await rejectSaves(page, pattern);
  await page.clock.install();
  await page.goto(`/document/${documentId}`);

  await typeInEditor(page, 'will fail');
  await page.clock.fastForward(AUTOSAVE_DELAY_MS);
  await expect(saveStatusButton(page, FAILED_SAVE_BUTTON)).toBeVisible();
  await expect(page.getByText('Could not save your changes.')).toHaveCount(1);

  await stopRejectingSaves(page, pattern);
  await saveStatusButton(page, FAILED_SAVE_BUTTON).click();
  await expect(saveStatusButton(page, 'Saved')).toBeVisible();

  await page.reload();
  await expect(page.getByText('will fail')).toBeVisible();
});

test('saves unsaved edits when opening another page', async ({
  page,
  request,
}) => {
  const documentId = await seedDocument(request, uniqueText('Leave'));
  const pattern = savePattern('document', documentId);
  const saves = trackSaves(page, pattern);
  await page.clock.install();
  await page.goto(`/document/${documentId}`);

  await typeInEditor(page, 'saved on leave');
  const saveFinished = page.waitForResponse(
    (response) =>
      response.request().method() === 'PATCH' && response.url() === pattern,
  );
  await page.getByRole('link', { name: 'Documents' }).first().click();
  await expect(page).toHaveURL(/\/document$/);
  await expect.poll(() => saves.length).toBe(1);
  await saveFinished;

  await page.goto(`/document/${documentId}`);
  await expect(page.getByText('saved on leave')).toBeVisible();
});

test('asks before leaving after a failed save, and staying keeps the edits', async ({
  page,
  request,
}) => {
  const documentId = await seedDocument(request, uniqueText('Stay'));
  await rejectSaves(page, savePattern('document', documentId));
  await page.clock.install();
  await page.goto(`/document/${documentId}`);

  await typeInEditor(page, 'keep me');
  await page.clock.fastForward(AUTOSAVE_DELAY_MS);
  await expect(saveStatusButton(page, FAILED_SAVE_BUTTON)).toBeVisible();

  await page.getByRole('link', { name: 'Documents' }).first().click();
  await expect(page.getByText('Leave without saving?')).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();

  await expect(page).toHaveURL(new RegExp(`/document/${documentId}$`));
  await expect(page.getByText('keep me')).toBeVisible();
});

test('shows the last saved text after leaving with a failed save', async ({
  page,
  request,
}) => {
  const documentId = await seedDocument(request, uniqueText('Dropped'));
  const pattern = savePattern('document', documentId);
  const editor = page.locator('[contenteditable="true"]');
  await page.clock.install();
  await page.goto(`/document/${documentId}`);
  await typeInEditor(page, 'saved text');
  await page.clock.fastForward(AUTOSAVE_DELAY_MS);
  await expect(saveStatusButton(page, 'Saved')).toBeVisible();

  await rejectSaves(page, pattern);
  await page.keyboard.type(' lost text');
  await page.clock.fastForward(AUTOSAVE_DELAY_MS);
  await expect(saveStatusButton(page, FAILED_SAVE_BUTTON)).toBeVisible();
  await page.getByRole('link', { name: 'Documents' }).first().click();
  await page.getByRole('button', { name: 'Leave', exact: true }).click();
  await expect(page).toHaveURL(/\/document$/);
  await stopRejectingSaves(page, pattern);
  await page.goBack();

  await expect(editor).toHaveText('saved text');
});

test('keeps the text of a save that fails after the user has left', async ({
  page,
  request,
}) => {
  const documentId = await seedDocument(request, uniqueText('Late failure'));
  const pattern = savePattern('document', documentId);
  let rejectHeldSave = () => {};
  const held = new Promise<void>((resolve) => {
    rejectHeldSave = resolve;
  });
  await page.route(pattern, async (route) => {
    if (route.request().method() !== 'PATCH') {
      return route.fallback();
    }
    await held;
    return route.fulfill({ status: 400 });
  });
  await page.clock.install();
  await page.goto(`/document/${documentId}`);

  await typeInEditor(page, 'still in the cache');
  await page.getByRole('link', { name: 'Documents' }).first().click();
  await expect(page).toHaveURL(/\/document$/);
  rejectHeldSave();
  await expect(page.getByText('Could not save your changes.')).toBeVisible();
  await page.goBack();

  await expect(page.locator('[contenteditable="true"]')).toHaveText(
    'still in the cache',
  );
});

test('asks the browser to confirm closing the tab with unsaved edits', async ({
  page,
  request,
}) => {
  const documentId = await seedDocument(request, uniqueText('Close'));
  await page.clock.install();
  await page.goto(`/document/${documentId}`);

  await typeInEditor(page, 'not saved yet');
  const dialogTypes: string[] = [];
  page.on('dialog', (dialog) => {
    dialogTypes.push(dialog.type());
    void dialog.dismiss();
  });
  await page.close({ runBeforeUnload: true });

  await expect.poll(() => dialogTypes).toEqual(['beforeunload']);
});

test('saves unsaved edits when the browser tab is hidden', async ({
  page,
  request,
}) => {
  const documentId = await seedDocument(request, uniqueText('Hidden'));
  const saves = trackSaves(page, savePattern('document', documentId));
  await page.clock.install();
  await page.goto(`/document/${documentId}`);

  await typeInEditor(page, 'saved when hidden');
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', {
      value: 'hidden',
      configurable: true,
    });
    document.dispatchEvent(new Event('visibilitychange'));
  });

  await expect.poll(() => saves.length).toBe(1);
});

test('shows the latest edits when reopening a document while its save runs', async ({
  page,
  request,
}) => {
  const documentId = await seedDocument(request, uniqueText('Reopen'));
  const pattern = savePattern('document', documentId);
  const saves = trackSaves(page, pattern);
  const releaseSave = await holdSaves(page, pattern, 1);
  await page.clock.install();
  await page.goto(`/document/${documentId}`);

  await typeInEditor(page, 'still saving');
  await page.clock.fastForward(AUTOSAVE_DELAY_MS);
  await expect.poll(() => saves.length).toBe(1);

  await page.getByRole('link', { name: 'Documents' }).first().click();
  await expect(page).toHaveURL(/\/document$/);
  await page.goBack();
  await expect(page.locator('[contenteditable="true"]')).toHaveCount(0);

  releaseSave();
  await expect(page.getByText('still saving')).toBeVisible();
  await expect(saveStatusButton(page, 'Saved')).toBeVisible();
});

test('sends no save and shows no error when the document is deleted with unsaved edits', async ({
  page,
  request,
}) => {
  const documentId = await seedDocument(request, uniqueText('Doomed'));
  const saves = trackSaves(page, savePattern('document', documentId));
  await page.clock.install();
  await page.goto(`/document/${documentId}`);

  await typeInEditor(page, 'never saved');
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Delete document' }).click();
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Delete' })
    .click();
  await expect(page).toHaveURL(/\/document$/);

  await page.clock.fastForward(AUTOSAVE_MAX_WAIT_MS);
  expect(saves).toHaveLength(0);
  await expect(page.getByText('Could not save your changes.')).toHaveCount(0);
});

test('saves to the original workspace after switching workspace', async ({
  page,
  request,
}) => {
  const documentId = await seedDocument(request, uniqueText('Switch'));
  const pattern = savePattern('document', documentId);
  const savedUrls: string[] = [];
  page.on('request', (saveRequest) => {
    if (
      saveRequest.method() === 'PATCH' &&
      saveRequest.url().endsWith(`/document/${documentId}`)
    ) {
      savedUrls.push(saveRequest.url());
    }
  });
  const releaseFirstSave = await holdSaves(page, pattern, 1);
  await page.clock.install();
  await page.goto(`/document/${documentId}`);

  await typeInEditor(page, 'first');
  await page.clock.fastForward(AUTOSAVE_DELAY_MS);
  await expect.poll(() => savedUrls.length).toBe(1);
  await page.keyboard.type(' second');

  const workspaceRow = page
    .getByRole('complementary')
    .getByRole('button')
    .first();
  await workspaceRow.click();
  await page.getByRole('menuitem', { name: 'Add workspace' }).click();
  await page.getByRole('dialog').getByLabel('Name').fill(uniqueText('Other'));
  await page.getByRole('button', { name: 'Create workspace' }).click();
  await workspaceRow.click();
  await page.getByRole('menuitem').filter({ hasText: 'Other' }).first().click();

  releaseFirstSave();
  await page.clock.fastForward(AUTOSAVE_MAX_WAIT_MS);
  await expect.poll(() => savedUrls.length).toBe(2);
  expect(new Set(savedUrls)).toEqual(new Set([pattern]));

  await expect
    .poll(async () => (await request.get(pattern)).text())
    .toContain('first second');
});

test('keeps saving later edits when deleting the document fails', async ({
  page,
  request,
}) => {
  const documentId = await seedDocument(request, uniqueText('Survivor'));
  const pattern = savePattern('document', documentId);
  await page.route(pattern, (route) =>
    route.request().method() === 'DELETE'
      ? route.fulfill({
          status: 500,
          contentType: 'application/problem+json',
          body: JSON.stringify({ type: 'about:blank', title: 'Server Error' }),
        })
      : route.fallback(),
  );
  await page.clock.install();
  await page.goto(`/document/${documentId}`);

  await typeInEditor(page, 'still here');
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Delete document' }).click();
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Delete' })
    .click();
  await expect(page).toHaveURL(new RegExp(`/document/${documentId}$`));

  await page.locator('[contenteditable="true"]').first().click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type(' and saved');
  await page.clock.fastForward(AUTOSAVE_DELAY_MS);
  await expect(saveStatusButton(page, 'Saved')).toBeVisible();

  await page.reload();
  await expect(page.getByText('still here and saved')).toBeVisible();
});
