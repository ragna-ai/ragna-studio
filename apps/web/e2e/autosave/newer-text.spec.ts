import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { test } from '../fixtures';
import { API_URL } from '../workflow-helpers';
import { readWorkspaceId } from '../worker-accounts';
import {
  conflictAlert,
  returnToTab,
  seedSocialPost,
  writeElsewhere,
} from './conflict-helpers';
import {
  AUTOSAVE_DELAY_MS,
  savePattern,
  saveStatusButton,
  seedDocument,
  seedTask,
  trackSaves,
  typeInEditor,
  uniqueText,
} from './helpers';
import { editor } from './retry-helpers';

function readResponse(page: Page, url: string) {
  return page.waitForResponse(
    (response) =>
      response.request().method() === 'GET' && response.url() === url,
  );
}

test('shows newer text of a document and a task on returning to the tab', async ({
  page,
  request,
}) => {
  const documentId = await seedDocument(request, uniqueText('Newer'));
  const documentPath = savePattern('document', documentId);
  await page.goto(`/document/${documentId}`);
  await expect(saveStatusButton(page, 'Saved')).toBeVisible();
  const documentSaves = trackSaves(page, documentPath);
  await writeElsewhere(request, documentPath, { content: 'newer content' });

  await returnToTab(page);

  await expect(editor(page)).toHaveText('newer content');
  expect(documentSaves).toHaveLength(0);

  const taskId = await seedTask(request, uniqueText('Newer'));
  await page.goto(`/tasks/${taskId}`);
  await expect(saveStatusButton(page, 'Saved')).toBeVisible();
  await writeElsewhere(request, savePattern('task', taskId), {
    title: 'Newer title',
    description: 'newer description',
  });

  await returnToTab(page);

  await expect(page.getByRole('textbox', { name: 'Rename task' })).toHaveValue(
    'Newer title',
  );
  await expect(editor(page)).toHaveText('newer description');
});

test('shows newer text of a social post on returning to the tab', async ({
  page,
  request,
}) => {
  const postId = await seedSocialPost(request, uniqueText('Older'));
  await page.goto(`/social/${postId}`);
  const field = page.getByRole('main').locator('textarea');
  await expect(field).toHaveValue(/Older/);
  await writeElsewhere(
    request,
    `${API_URL}/workspace/${readWorkspaceId()}/social-post/${postId}`,
    { content: 'newer post' },
  );

  await returnToTab(page);

  await expect(field).toHaveValue('newer post');
});

test('keeps unsaved edits when newer text arrives', async ({
  page,
  request,
}) => {
  const documentId = await seedDocument(request, uniqueText('Unsaved'));
  const documentPath = savePattern('document', documentId);
  await page.clock.install();
  await page.goto(`/document/${documentId}`);
  await expect(saveStatusButton(page, 'Saved')).toBeVisible();
  await writeElsewhere(request, documentPath, { content: 'theirs' });
  await typeInEditor(page, 'mine');
  const read = readResponse(page, documentPath);

  await returnToTab(page);
  await read;
  await page.clock.fastForward(AUTOSAVE_DELAY_MS);

  await expect(
    conflictAlert(page, 'This document was changed elsewhere'),
  ).toBeVisible();
  await expect(editor(page)).toHaveText('mine');
});
