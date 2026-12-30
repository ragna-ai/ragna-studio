import { expect } from '@playwright/test';
import type { APIRequestContext, Page } from '@playwright/test';
import { test } from '../fixtures';
import {
  CONFLICT_STATUS,
  conflictAlert,
  keepMine,
  writeElsewhere,
} from './conflict-helpers';
import {
  AUTOSAVE_DELAY_MS,
  holdSaves,
  savePattern,
  saveStatusButton,
  seedDocument,
  seedTask,
  typeInEditor,
  uniqueText,
} from './helpers';
import { editor, savedResponse, warnsBeforeClosing } from './retry-helpers';

const DOCUMENT_TITLE = 'This document was changed elsewhere';

/** The message about a conflict found after the user left. */
function conflictMessage(page: Page) {
  return page
    .locator('[data-sonner-toast][data-removed="false"]')
    .filter({ hasText: 'Not saved. There is a newer version.' });
}

function openButton(page: Page) {
  return conflictMessage(page).getByRole('button', { name: 'Open' });
}

/** Types into a document changed elsewhere, and leaves before the save starts. */
async function leaveDocumentWithConflict(
  page: Page,
  request: APIRequestContext,
  title = uniqueText('Left'),
) {
  const documentId = await seedDocument(request, title);
  await page.clock.install();
  await page.goto(`/document/${documentId}`);
  await expect(saveStatusButton(page, 'Saved')).toBeVisible();
  await writeElsewhere(request, savePattern('document', documentId), {
    content: 'theirs',
  });
  await typeInEditor(page, 'mine');
  await page.getByRole('link', { name: 'Documents' }).first().click();
  await expect(page).toHaveURL(/\/document$/);
  await expect(conflictMessage(page)).toContainText(title);
  return documentId;
}

test('asks before leaving a document with a conflict', async ({
  page,
  request,
}) => {
  const documentId = await seedDocument(request, uniqueText('Asked'));
  await page.clock.install();
  await page.goto(`/document/${documentId}`);
  await expect(saveStatusButton(page, 'Saved')).toBeVisible();
  await writeElsewhere(request, savePattern('document', documentId), {
    content: 'theirs',
  });
  await typeInEditor(page, 'mine');
  await page.clock.fastForward(AUTOSAVE_DELAY_MS);
  await expect(conflictAlert(page, DOCUMENT_TITLE)).toBeVisible();

  await page.getByRole('link', { name: 'Documents' }).first().click();
  await expect(page.getByText('Leave without saving?')).toBeVisible();
  await page.getByRole('button', { name: 'Leave', exact: true }).click();

  await expect(page).toHaveURL(/\/document$/);
  await expect(conflictMessage(page)).toHaveCount(0);
  await page.goBack();
  await expect(editor(page)).toHaveText('theirs');
});

test('opens the document from the message with the text and the conflict', async ({
  page,
  request,
}) => {
  const documentId = await leaveDocumentWithConflict(page, request);
  await expect(
    conflictMessage(page).getByRole('button', { name: 'Retry' }),
  ).toHaveCount(0);

  await openButton(page).click();

  await expect(page).toHaveURL(`/document/${documentId}`);
  await expect(editor(page)).toHaveText('mine');
  await expect(conflictAlert(page, DOCUMENT_TITLE)).toBeVisible();
  await expect(conflictMessage(page)).toHaveCount(0);
  const saved = savedResponse(page);
  await keepMine(page, DOCUMENT_TITLE);
  await saved;
  await page.reload();
  await expect(editor(page)).toHaveText('mine');
});

test('opens the document in its own workspace after a switch', async ({
  page,
  request,
}) => {
  const documentId = await leaveDocumentWithConflict(page, request);
  const workspaceRow = page.getByRole('button', {
    name: /, switch workspace$/,
  });
  const workspaceName = uniqueText('Other');
  await workspaceRow.click();
  await page.getByRole('menuitem', { name: 'Add workspace' }).click();
  await page.getByRole('dialog').getByLabel('Name').fill(workspaceName);
  await page.getByRole('button', { name: 'Create workspace' }).click();
  await workspaceRow.click();
  await page.getByRole('menuitem').filter({ hasText: workspaceName }).click();
  await expect(workspaceRow).toContainText(workspaceName);

  await openButton(page).click();

  await expect(page).toHaveURL(`/document/${documentId}`);
  await expect(editor(page)).toHaveText('mine');
  await expect(conflictAlert(page, DOCUMENT_TITLE)).toBeVisible();
});

test('gives the text up when the conflict message is closed', async ({
  page,
  request,
}) => {
  await leaveDocumentWithConflict(page, request);

  await conflictMessage(page).getByRole('button', { name: 'Close' }).click();

  await expect(conflictMessage(page)).toHaveCount(0);
  await expect.poll(() => warnsBeforeClosing(page)).toBe(false);
  await page.goBack();
  await expect(editor(page)).toHaveText('theirs');
});

test('shows one message for the title and description of a task', async ({
  page,
  request,
}) => {
  const taskId = await seedTask(request, uniqueText('Both'));
  await page.clock.install();
  await page.goto(`/tasks/${taskId}`);
  await expect(saveStatusButton(page, 'Saved')).toBeVisible();
  await writeElsewhere(request, savePattern('task', taskId), {
    title: 'Their title',
    description: 'Their description',
  });
  // Leaving the title field saves at once, so the answers come only after the user has left.
  const release = await holdSaves(page, savePattern('task', taskId), 2);
  const titleField = page.getByRole('textbox', { name: 'Rename task' });
  await titleField.fill('My title');
  await typeInEditor(page, 'My description');
  await page.getByRole('link', { name: 'Tasks' }).first().click();
  await expect(page).toHaveURL(/\/tasks$/);
  release();
  await expect(conflictMessage(page)).toHaveCount(1);

  await openButton(page).click();

  await expect(titleField).toHaveValue('My title');
  await expect(editor(page)).toHaveText('My description');
  await expect(
    conflictAlert(page, 'The title was changed elsewhere'),
  ).toBeVisible();
  await expect(
    conflictAlert(page, 'The description was changed elsewhere'),
  ).toBeVisible();
  await expect(saveStatusButton(page, CONFLICT_STATUS)).toBeVisible();
  await expect(conflictMessage(page)).toHaveCount(0);
});

for (const resource of ['document', 'task'] as const) {
  test(`raises no conflict when a ${resource} is opened again after an own save`, async ({
    page,
    request,
  }) => {
    const seed = resource === 'document' ? seedDocument : seedTask;
    const id = await seed(request, uniqueText('Own save'));
    const path = resource === 'document' ? '/document' : '/tasks';
    const listLink = resource === 'document' ? 'Documents' : 'Tasks';
    await page.clock.install();
    await page.goto(`${path}/${id}`);
    await expect(saveStatusButton(page, 'Saved')).toBeVisible();
    const first = savedResponse(page);
    await typeInEditor(page, 'first');
    await page.clock.fastForward(AUTOSAVE_DELAY_MS);
    await first;
    await page.getByRole('link', { name: listLink }).first().click();
    await expect(page).toHaveURL(new RegExp(`${path}$`));
    await page.goBack();
    await expect(editor(page)).toHaveText('first');

    const second = savedResponse(page);
    await editor(page).fill('second');
    await page.clock.fastForward(AUTOSAVE_DELAY_MS);
    await second;

    await expect(saveStatusButton(page, 'Saved')).toBeVisible();
  });
}
