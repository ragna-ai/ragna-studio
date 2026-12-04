import { expect } from '@playwright/test';
import { test } from './fixtures';
import { z } from 'zod';
import { readWorkspaceId } from './worker-accounts';

const API_URL = 'http://localhost:3110';

const taskResponseSchema = z.object({ task: z.object({ id: z.string() }) });

test('saves an edited title from the top bar save button', async ({
  page,
  request,
}) => {
  const title = `Before ${crypto.randomUUID().slice(0, 8)}`;
  const newTitle = `After ${crypto.randomUUID().slice(0, 8)}`;
  const response = await request.post(
    `${API_URL}/workspace/${readWorkspaceId()}/task`,
    {
      data: { title },
    },
  );
  expect(response.ok()).toBe(true);
  const { task } = taskResponseSchema.parse(await response.json());

  await page.goto(`/tasks/${task.id}`);

  const saveButton = page
    .getByRole('banner')
    .getByRole('button', { name: 'Saved' });
  await expect(saveButton).toBeVisible();

  await page.getByRole('textbox', { name: 'Rename task' }).fill(newTitle);
  await saveButton.click();
  await expect(saveButton).toBeVisible();

  await page.reload();
  await expect(page.getByRole('textbox', { name: 'Rename task' })).toHaveValue(
    newTitle,
  );
});

test('keeps the last column of the task list visible for a very long title', async ({
  page,
  request,
}) => {
  const title = `Long ${crypto.randomUUID().slice(0, 8)} ${'verylongtitle'.repeat(18)}`;
  const response = await request.post(
    `${API_URL}/workspace/${readWorkspaceId()}/task`,
    {
      data: { title },
    },
  );
  expect(response.ok()).toBe(true);

  await page.goto('/tasks');
  await page.getByRole('tab', { name: 'List' }).click();

  await expect(
    page.getByRole('columnheader', { name: 'Assignee' }),
  ).toBeVisible();
  const overflow = await page
    .getByRole('table')
    .evaluate(
      (element) =>
        element.scrollWidth -
        (element.parentElement?.clientWidth ?? element.scrollWidth),
    );
  expect(overflow).toBeLessThanOrEqual(0);
});
