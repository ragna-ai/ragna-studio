import { expect } from '@playwright/test';
import type { APIRequestContext, Page } from '@playwright/test';
import { test } from '../fixtures';
import { readWorkspaceId } from '../worker-accounts';
import {
  API_URL,
  seedTriggerAndAgentWorkflow,
  uniqueName,
} from '../workflow-helpers';
import { ALPHA, stubMailbox } from './email-stub';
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
import {
  editor,
  errorMessage,
  failNextSaveLater,
  retryButton,
  savedResponse,
  warnsBeforeClosing,
} from './retry-helpers';

const NOT_SAVED = 'Not saved. Click to retry.';
const LEAVE_QUESTION = 'Leave without saving?';

/** Types into a saved document, leaves, and lets the next save fail. */
async function leaveDocumentWithFailingSave(
  page: Page,
  request: APIRequestContext,
  title = uniqueText('Takeover'),
) {
  const documentId = await seedDocument(request, title);
  const pattern = savePattern('document', documentId);
  await page.clock.install();
  await page.goto(`/document/${documentId}`);
  const saved = savedResponse(page);
  await typeInEditor(page, 'saved text');
  await page.clock.fastForward(AUTOSAVE_DELAY_MS);
  await saved;
  const rejectSave = await failNextSaveLater(page, pattern);
  await page.keyboard.type(' unsaved text');
  await page.getByRole('link', { name: 'Documents' }).first().click();
  await expect(page).toHaveURL(/\/document$/);
  rejectSave();
  await expect(retryButton(page)).toBeVisible();
  return documentId;
}

async function typeAtEnd(page: Page, text: string) {
  await editor(page).click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type(text);
}

test('names the document in the error message', async ({ page, request }) => {
  const title = uniqueText('Named');
  await leaveDocumentWithFailingSave(page, request, title);

  await expect(errorMessage(page)).toContainText(title);
});

test('keeps the unsaved text when the cached copy is gone', async ({
  page,
  request,
}) => {
  await leaveDocumentWithFailingSave(page, request);
  await page.clock.fastForward(6 * 60_000);
  await page.goBack();

  await expect(editor(page)).toHaveText('saved text unsaved text');
  await expect(saveStatusButton(page, NOT_SAVED)).toBeVisible();
  const saved = savedResponse(page);
  await typeAtEnd(page, '!');
  await page.clock.fastForward(AUTOSAVE_DELAY_MS);
  await saved;

  await page.reload();
  await expect(editor(page)).toHaveText('saved text unsaved text!');
});

test('shows a reopened document as not saved until the user retries', async ({
  page,
  request,
}) => {
  const documentId = await leaveDocumentWithFailingSave(page, request);
  const saves = trackSaves(page, savePattern('document', documentId));
  await page.goBack();

  await expect(saveStatusButton(page, NOT_SAVED)).toBeVisible();
  await expect(errorMessage(page)).toHaveCount(0);
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', {
      value: 'hidden',
      configurable: true,
    });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  expect(await warnsBeforeClosing(page)).toBe(true);
  await page.getByRole('link', { name: 'Documents' }).first().click();
  await expect(page.getByText(LEAVE_QUESTION)).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();
  expect(saves).toHaveLength(0);

  const saved = savedResponse(page);
  await saveStatusButton(page, NOT_SAVED).click();
  await saved;

  await expect(saveStatusButton(page, 'Saved')).toBeVisible();
  await expect.poll(() => warnsBeforeClosing(page)).toBe(false);
  await page.reload();
  await expect(editor(page)).toHaveText('saved text unsaved text');
});

test('shows the last saved text after leaving a reopened document', async ({
  page,
  request,
}) => {
  await leaveDocumentWithFailingSave(page, request);
  await page.goBack();
  await expect(saveStatusButton(page, NOT_SAVED)).toBeVisible();

  await page.getByRole('link', { name: 'Documents' }).first().click();
  await page.getByRole('button', { name: 'Leave', exact: true }).click();
  await expect(page).toHaveURL(/\/document$/);
  await expect(errorMessage(page)).toHaveCount(0);
  await page.goBack();

  await expect(editor(page)).toHaveText('saved text');
});

for (const field of ['title', 'description'] as const) {
  test(`takes over an unsaved task ${field}`, async ({ page, request }) => {
    const taskId = await seedTask(request, uniqueText('Task'));
    const text = uniqueText('Unsaved');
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
    await expect(retryButton(page)).toBeVisible();
    await page.clock.fastForward(6 * 60_000);
    await page.goBack();

    if (field === 'title') {
      await expect(titleField).toHaveValue(text);
    } else {
      await expect(editor(page)).toHaveText(text);
    }
    await expect(errorMessage(page)).toHaveCount(0);
    const saves = trackSaves(page, savePattern('task', taskId));
    if (field === 'title') {
      await titleField.focus();
      await titleField.blur();
    }
    await expect(saveStatusButton(page, NOT_SAVED)).toBeVisible();
    expect(saves).toHaveLength(0);
    const saved = savedResponse(page);
    await saveStatusButton(page, NOT_SAVED).click();
    await saved;
    await page.reload();
    if (field === 'title') {
      await expect(titleField).toHaveValue(text);
    } else {
      await expect(editor(page)).toHaveText(text);
    }
  });
}

test('takes over an unsaved email draft', async ({ page }) => {
  const mailbox = await stubMailbox(page);
  await page.clock.install();
  await page.goto(`/mail/${ALPHA.threadId}`);
  await page
    .getByRole('button', { name: 'Switch to your private workspace' })
    .click();
  const subject = page.getByPlaceholder('Subject');
  await expect(subject).toHaveValue(ALPHA.draftSubject);
  const releaseSave = mailbox.holdNextSave();
  mailbox.failNextSave();
  await subject.fill('Unsaved subject');
  await typeInEditor(page, 'unsaved body ');
  await page.getByRole('link', { name: 'Docs' }).click();
  await expect(page).toHaveURL(/\/document$/);
  await expect.poll(() => mailbox.patches.length).toBe(1);
  releaseSave();
  await expect(retryButton(page)).toBeVisible();
  await page.clock.fastForward(6 * 60_000);
  await page.goBack();

  await expect(subject).toHaveValue('Unsaved subject');
  await expect(editor(page)).toContainText('unsaved body');
  await expect(errorMessage(page)).toHaveCount(0);
  expect(mailbox.patches).toHaveLength(1);
  await page.getByRole('button', { name: NOT_SAVED }).click();

  await expect.poll(() => mailbox.patches.length).toBe(2);
  expect(mailbox.patches[1]?.body.subject).toBe('Unsaved subject');
  expect(mailbox.patches[1]?.body.text).toContain('unsaved body');
});

test('takes over an unsaved email category description', async ({ page }) => {
  const category = {
    id: '01900000-0000-7000-8000-0000000000d1',
    name: 'Invoices',
    color: '#78716c',
    description: 'Saved description',
    autoDraft: false,
  };
  let isFailing = true;
  const sent: string[] = [];
  // Connects a mail account. The category route below wins over its empty list.
  await stubMailbox(page);
  await page.route(`${API_URL}/email/category**`, (route) => {
    const headers = {
      'access-control-allow-origin': 'http://localhost:3100',
      'access-control-allow-credentials': 'true',
    };
    if (route.request().method() !== 'PATCH') {
      return route.fulfill({ json: { categories: [category] }, headers });
    }
    sent.push(route.request().postData() ?? '');
    return isFailing
      ? route.fulfill({ status: 400, headers })
      : route.fulfill({ json: { category }, headers });
  });
  const field = page.getByPlaceholder(/Describe/);
  await page.clock.install();
  await page.goto('/settings/mail/categories');
  await page
    .getByRole('button', { name: 'Switch to your private workspace' })
    .click();
  await expect(field).toHaveValue(category.description);
  await field.fill('Unsaved description');
  await page.evaluate(() => {
    history.pushState(history.state, '', '/settings/profile');
    dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
  });
  // The message shown before the row was gone makes way for the one with a retry.
  await expect(retryButton(page)).toBeVisible();
  await expect(errorMessage(page)).toHaveCount(1);
  await expect(errorMessage(page)).toContainText('Invoices');
  await page.goBack();

  await expect(field).toHaveValue('Unsaved description');
  await expect(errorMessage(page)).toHaveCount(0);
  isFailing = false;
  const saved = savedResponse(page);
  await page.getByRole('button', { name: NOT_SAVED }).click();
  await saved;

  await expect(page.getByRole('button', { name: NOT_SAVED })).toHaveCount(0);
  expect(sent.at(-1)).toContain('Unsaved description');
});

function workflowPattern(workflowId: string): string {
  return `${API_URL}/workspace/${readWorkspaceId()}/workflow/${workflowId}`;
}

async function leaveWorkflow(page: Page) {
  await page.getByRole('link', { name: 'Workflows' }).first().click();
  await expect(page).toHaveURL(/\/workflow$/);
}

test('takes over an unsaved workflow step', async ({ page, request }) => {
  const workflowId = await seedTriggerAndAgentWorkflow(
    request,
    uniqueName('Step takeover'),
  );
  const rejectSave = await failNextSaveLater(page, workflowPattern(workflowId));
  await page.clock.install();
  await page.goto(`/workflow/${workflowId}`);
  await page.getByText('First agent', { exact: true }).click();
  await page
    .getByRole('dialog')
    .getByRole('textbox', { name: 'Step name' })
    .fill('Unsaved step');
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  await leaveWorkflow(page);
  rejectSave();
  await expect(retryButton(page)).toBeVisible();
  await page.clock.fastForward(6 * 60_000);
  await page.goBack();

  await expect(page.getByText('Unsaved step', { exact: true })).toBeVisible();
  await expect(errorMessage(page)).toHaveCount(0);
  const saved = savedResponse(page);
  await page
    .getByRole('main')
    .getByRole('button', { name: 'Retry', exact: true })
    .click();
  await saved;
  await page.reload();
  await expect(page.getByText('Unsaved step', { exact: true })).toBeVisible();
});

test('retries in the workflow’s own workspace after a switch', async ({
  page,
  request,
}) => {
  const workflowId = await seedTriggerAndAgentWorkflow(
    request,
    uniqueName('Workspace retry'),
  );
  const pattern = workflowPattern(workflowId);
  const rejectSave = await failNextSaveLater(page, pattern);
  await page.clock.install();
  await page.goto(`/workflow/${workflowId}`);
  await page.getByRole('button', { name: 'Workflow settings' }).click();
  await page.getByRole('dialog').getByLabel('Name').fill(uniqueName('New'));
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  await leaveWorkflow(page);
  rejectSave();
  await expect(retryButton(page)).toBeVisible();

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

  const saved = savedResponse(page);
  await retryButton(page).click();

  expect((await saved).url()).toBe(pattern);
});

test('drops the unsaved text on sign-out', async ({ page, request }) => {
  await leaveDocumentWithFailingSave(page, request);
  // Stubbed, so the worker's session stays valid for the other tests.
  await page.route(`${API_URL}/auth/sign-out`, (route) =>
    route.fulfill({
      json: { success: true },
      headers: {
        'access-control-allow-origin': 'http://localhost:3100',
        'access-control-allow-credentials': 'true',
      },
    }),
  );

  await page.locator('button.sidebar-menu-row').last().click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();

  await expect(page).toHaveURL(/\/auth\/login$/);
  await expect(errorMessage(page)).toHaveCount(0);
  await expect.poll(() => warnsBeforeClosing(page)).toBe(false);
});
