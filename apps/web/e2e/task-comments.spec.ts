import { expect } from '@playwright/test';
import { test } from './fixtures';
import { z } from 'zod';
import { readWorkspaceId } from './worker-accounts';

const API_URL = 'http://localhost:3110';

const taskResponseSchema = z.object({ task: z.object({ id: z.string() }) });

test('posts a comment, then shows it after a reload and marks an edit', async ({
  page,
  request,
}) => {
  const response = await request.post(
    `${API_URL}/workspace/${readWorkspaceId()}/task`,
    {
      data: { title: `Comments ${crypto.randomUUID().slice(0, 8)}` },
    },
  );
  expect(response.ok()).toBe(true);
  const { task } = taskResponseSchema.parse(await response.json());
  const comment = `First comment ${crypto.randomUUID().slice(0, 8)}`;
  const editedComment = `Edited comment ${crypto.randomUUID().slice(0, 8)}`;

  await page.goto(`/tasks/${task.id}`);
  await expect(page.getByText('No comments yet.')).toBeVisible();

  const comments = page.getByRole('region', { name: 'Comments' });
  await comments.locator('[contenteditable="true"]').click();
  await page.keyboard.type(comment);
  await page.getByRole('button', { name: 'Comment', exact: true }).click();
  await expect(page.getByText(comment)).toBeVisible();

  await page.reload();
  const item = page.getByTestId('task-comment');
  await expect(item.getByText(comment)).toBeVisible();
  await expect(item.getByText('(edited)')).toHaveCount(0);

  await item.getByRole('button', { name: 'Edit' }).click();
  const editor = item.locator('[contenteditable="true"]');
  await editor.click();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type(editedComment);
  await item.getByRole('button', { name: 'Save' }).click();

  await expect(item.getByText(editedComment)).toBeVisible();
  await expect(item.getByText('(edited)')).toBeVisible();
});
