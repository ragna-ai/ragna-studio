import { expect } from '@playwright/test';
import { test } from '../fixtures';
import {
  AUTOSAVE_DELAY_MS,
  savePattern,
  saveStatusButton,
  seedTask,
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
  expect(sent.postDataJSON()).toEqual({ title: newTitle });
  await expect(page).toHaveURL(new RegExp(`/tasks/${subtaskId}$`));
});
