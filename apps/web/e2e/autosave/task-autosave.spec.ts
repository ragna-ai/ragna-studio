import { expect } from '@playwright/test';
import { test } from '../fixtures';
import {
  AUTOSAVE_DELAY_MS,
  holdSaves,
  rejectSaves,
  savePattern,
  saveStatusButton,
  seedTask,
  stopRejectingSaves,
  typeInEditor,
  uniqueText,
} from './helpers';

test('saves an edited task title after a pause', async ({ page, request }) => {
  const taskId = await seedTask(request, uniqueText('Before'));
  const newTitle = uniqueText('After');
  await page.clock.install();
  await page.goto(`/tasks/${taskId}`);
  await expect(saveStatusButton(page, 'Saved')).toBeVisible();

  await page.getByRole('textbox', { name: 'Rename task' }).fill(newTitle);
  await page.clock.fastForward(AUTOSAVE_DELAY_MS);
  await expect(saveStatusButton(page, 'Saved')).toBeVisible();

  await page.reload();
  await expect(page.getByRole('textbox', { name: 'Rename task' })).toHaveValue(
    newTitle,
  );
});

test('saves an edited task description after a pause', async ({
  page,
  request,
}) => {
  const taskId = await seedTask(request, uniqueText('Described'));
  const description = uniqueText('Details');
  await page.clock.install();
  await page.goto(`/tasks/${taskId}`);
  await expect(saveStatusButton(page, 'Saved')).toBeVisible();

  await typeInEditor(page, description);
  await page.clock.fastForward(AUTOSAVE_DELAY_MS);
  await expect(saveStatusButton(page, 'Saved')).toBeVisible();

  await page.reload();
  await expect(page.getByText(description)).toBeVisible();
});

test('shows the last saved description after leaving with a failed save', async ({
  page,
  request,
}) => {
  const taskId = await seedTask(request, uniqueText('Dropped'));
  const pattern = savePattern('task', taskId);
  const editor = page.locator('[contenteditable="true"]').first();
  await page.clock.install();
  await page.goto(`/tasks/${taskId}`);
  await expect(saveStatusButton(page, 'Saved')).toBeVisible();
  const saved = page.waitForResponse(
    (response) => response.request().method() === 'PATCH',
  );
  await typeInEditor(page, 'saved text');
  await page.clock.fastForward(AUTOSAVE_DELAY_MS);
  await saved;

  await rejectSaves(page, pattern);
  await page.keyboard.type(' lost text');
  await page.clock.fastForward(AUTOSAVE_DELAY_MS);
  await expect(
    saveStatusButton(page, 'Not saved. Click to retry.'),
  ).toBeVisible();
  await page.getByRole('link', { name: 'Tasks' }).first().click();
  await page.getByRole('button', { name: 'Leave', exact: true }).click();
  await expect(page).toHaveURL(/\/tasks$/);
  await stopRejectingSaves(page, pattern);
  await page.goBack();

  await expect(editor).toHaveText('saved text');
});

test('drops a rejected title but keeps a description that is still saving', async ({
  page,
  request,
}) => {
  const title = uniqueText('Kept title');
  const taskId = await seedTask(request, title);
  const pattern = savePattern('task', taskId);
  const titleField = page.getByRole('textbox', { name: 'Rename task' });
  const editor = page.locator('[contenteditable="true"]').first();
  const releaseDescription = await holdSaves(page, pattern, 1);
  await page.clock.install();
  await page.goto(`/tasks/${taskId}`);
  await expect(saveStatusButton(page, 'Saved')).toBeVisible();
  const descriptionSent = page.waitForRequest(
    (sent) => sent.method() === 'PATCH',
  );
  await typeInEditor(page, 'new description');
  await page.clock.fastForward(AUTOSAVE_DELAY_MS);
  await descriptionSent;

  // Registered last, so it sees the saves first and passes the description on.
  await page.route(pattern, (route) =>
    route.request().postData()?.includes('"title"')
      ? route.fulfill({ status: 400 })
      : route.fallback(),
  );
  await titleField.fill('Lost title');
  await page.clock.fastForward(AUTOSAVE_DELAY_MS);
  await expect(
    saveStatusButton(page, 'Not saved. Click to retry.'),
  ).toBeVisible();
  await page.getByRole('link', { name: 'Tasks' }).first().click();
  await page.getByRole('button', { name: 'Leave', exact: true }).click();
  await expect(page).toHaveURL(/\/tasks$/);
  const descriptionSaved = page.waitForResponse(
    (response) => response.request().method() === 'PATCH',
  );
  releaseDescription();
  await descriptionSaved;
  await page.goBack();

  await expect(titleField).toHaveValue(title);
  await expect(editor).toHaveText('new description');
});

test('saves the title to the first task when a subtask opens at once', async ({
  page,
  request,
}) => {
  const parentId = await seedTask(request, uniqueText('Parent'));
  const subtaskTitle = uniqueText('Child');
  const subtaskId = await seedTask(request, subtaskTitle, parentId);
  const newTitle = uniqueText('Renamed');
  const titleField = page.getByRole('textbox', { name: 'Rename task' });
  await page.clock.install();
  await page.goto(`/tasks/${parentId}`);
  await page.getByRole('link', { name: subtaskTitle }).click();
  await expect(titleField).toHaveValue(subtaskTitle);
  await page.goBack();
  await expect(titleField).not.toHaveValue(subtaskTitle);

  await titleField.fill(newTitle);
  const save = page.waitForRequest((sent) => sent.method() === 'PATCH');
  // History keeps the field focused, so no blur saves the title first.
  await page.goForward();

  const sent = await save;
  expect(sent.url()).toBe(savePattern('task', parentId));
  expect(sent.postDataJSON()).toEqual({
    title: newTitle,
    expectedTitleVersion: 1,
  });
  await expect(page).toHaveURL(new RegExp(`/tasks/${subtaskId}$`));
});
