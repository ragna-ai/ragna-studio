import { expect } from '@playwright/test';
import { test } from '../fixtures';
import {
  AUTOSAVE_DELAY_MS,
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
