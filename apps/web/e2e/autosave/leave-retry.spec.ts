import { expect } from '@playwright/test';
import type { APIRequestContext, Page } from '@playwright/test';
import { test } from '../fixtures';
import { ALPHA, stubMailbox } from './email-stub';
import {
  savePattern,
  saveStatusButton,
  seedDocument,
  seedTask,
  typeInEditor,
  uniqueText,
} from './helpers';
import {
  closeButton,
  editor,
  errorMessage,
  failNextSaveLater,
  retryButton,
  savedResponse,
  warnsBeforeClosing,
} from './retry-helpers';

/** Types into a new document, leaves, and lets the save fail. */
async function leaveDocumentWithFailingSave(
  page: Page,
  request: APIRequestContext,
  text: string,
) {
  const documentId = await seedDocument(request, uniqueText('Left behind'));
  const pattern = savePattern('document', documentId);
  const rejectSave = await failNextSaveLater(page, pattern);
  await page.clock.install();
  await page.goto(`/document/${documentId}`);
  await typeInEditor(page, text);
  await page.getByRole('link', { name: 'Documents' }).first().click();
  await expect(page).toHaveURL(/\/document$/);
  rejectSave();
  await expect(retryButton(page)).toBeVisible();
  return { documentId, pattern };
}

test('saves a document from the error message after the user has left', async ({
  page,
  request,
}) => {
  const { documentId } = await leaveDocumentWithFailingSave(
    page,
    request,
    'brought back',
  );
  expect(await warnsBeforeClosing(page)).toBe(true);

  const saved = savedResponse(page);
  await retryButton(page).click();
  await saved;

  await expect(errorMessage(page)).toHaveCount(0);
  await expect.poll(() => warnsBeforeClosing(page)).toBe(false);
  await page.goto(`/document/${documentId}`);
  await expect(editor(page)).toHaveText('brought back');
});

test('offers the retry again when it fails too', async ({ page, request }) => {
  const { pattern } = await leaveDocumentWithFailingSave(
    page,
    request,
    'still failing',
  );
  await page.route(pattern, (route) =>
    route.request().method() === 'PATCH'
      ? route.fulfill({ status: 400 })
      : route.fallback(),
  );

  const rejected = page.waitForResponse(
    (response) => response.request().method() === 'PATCH',
  );
  await retryButton(page).click();
  await rejected;

  await expect(retryButton(page)).toHaveCount(1);
  expect(await warnsBeforeClosing(page)).toBe(true);
});

test('gives the text up when the error message is closed', async ({
  page,
  request,
}) => {
  await leaveDocumentWithFailingSave(page, request, 'given up');

  await closeButton(page).click();

  await expect(errorMessage(page)).toHaveCount(0);
  await expect.poll(() => warnsBeforeClosing(page)).toBe(false);
  await page.goBack();
  await expect(editor(page)).toBeVisible();
  await expect(editor(page)).not.toContainText('given up');
});

test('keeps the error message when settings open', async ({
  page,
  request,
}) => {
  await leaveDocumentWithFailingSave(page, request, 'across layouts');

  await page.evaluate(() => {
    history.pushState(history.state, '', '/settings/profile');
    dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
  });
  await expect(page.getByRole('main')).toBeVisible();

  await expect(retryButton(page)).toBeVisible();
});

for (const field of ['title', 'description'] as const) {
  test(`saves a task ${field} from the error message after the user has left`, async ({
    page,
    request,
  }) => {
    const taskId = await seedTask(request, uniqueText('Task'));
    const text = uniqueText('Retried');
    const rejectSave = await failNextSaveLater(
      page,
      savePattern('task', taskId),
    );
    const titleField = page.getByRole('textbox', { name: 'Rename task' });
    await page.clock.install();
    await page.goto(`/tasks/${taskId}`);
    await expect(saveStatusButton(page, 'Saved')).toBeVisible();
    if (field === 'title') {
      await titleField.fill(text);
    } else {
      await typeInEditor(page, text);
    }
    await page.getByRole('link', { name: 'Tasks' }).first().click();
    await expect(page).toHaveURL(/\/tasks$/);
    rejectSave();

    const saved = savedResponse(page);
    await retryButton(page).click();
    await saved;

    await expect(errorMessage(page)).toHaveCount(0);
    await page.goto(`/tasks/${taskId}`);
    if (field === 'title') {
      await expect(titleField).toHaveValue(text);
    } else {
      await expect(editor(page)).toHaveText(text);
    }
  });
}

test('saves an email draft body from the error message after the composer is gone', async ({
  page,
}) => {
  const mailbox = await stubMailbox(page);
  await page.clock.install();
  await page.goto(`/mail/${ALPHA.threadId}`);
  await page
    .getByRole('button', { name: 'Switch to your private workspace' })
    .click();
  await expect(page.getByPlaceholder('Subject')).toHaveValue(
    ALPHA.draftSubject,
  );
  const releaseSave = mailbox.holdNextSave();
  mailbox.failNextSave();
  await typeInEditor(page, 'typed before leaving ');
  await page.getByRole('link', { name: 'Docs' }).click();
  await expect(page).toHaveURL(/\/document$/);
  await expect.poll(() => mailbox.patches.length).toBe(1);
  releaseSave();

  await retryButton(page).click();

  await expect.poll(() => mailbox.patches.length).toBe(2);
  expect(mailbox.patches[1]?.draftId).toBe(ALPHA.draftId);
  expect(mailbox.patches[1]?.body.text).toContain('typed before leaving');
  await expect(errorMessage(page)).toHaveCount(0);
  await expect.poll(() => warnsBeforeClosing(page)).toBe(false);
});
