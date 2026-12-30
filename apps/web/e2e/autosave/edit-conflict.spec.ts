import { expect } from '@playwright/test';
import type { APIRequestContext, Page } from '@playwright/test';
import { test } from '../fixtures';
import { seedApprovedAgent } from '../agent-helpers';
import { API_URL } from '../workflow-helpers';
import {
  CONFLICT_STATUS,
  conflictAlert,
  keepMine,
  loadNewVersion,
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
  uniqueText,
} from './helpers';
import { editor, savedResponse } from './retry-helpers';
import { readWorkspaceId } from '../worker-accounts';

const DOCUMENT_TITLE = 'This document was changed elsewhere';

/** One autosaving text of one form, as the user and a second writer see it. */
interface Form {
  name: string;
  alertTitle: string;
  seed: (request: APIRequestContext) => Promise<string>;
  pagePath: (id: string) => string;
  apiPath: (id: string) => string;
  textField: 'content' | 'title' | 'description';
  fill: (page: Page, text: string) => Promise<void>;
  expectText: (page: Page, text: string) => Promise<void>;
}

async function fillEditor(page: Page, text: string) {
  await editor(page).fill(text);
}

async function expectEditorText(page: Page, text: string) {
  await expect(editor(page)).toHaveText(text);
}

function titleField(page: Page) {
  return page.getByRole('textbox', { name: 'Rename task' });
}

function postField(page: Page) {
  return page.getByRole('main').locator('textarea');
}

const forms: Form[] = [
  {
    name: 'document',
    alertTitle: DOCUMENT_TITLE,
    seed: (request) => seedDocument(request, uniqueText('Conflict')),
    pagePath: (id) => `/document/${id}`,
    apiPath: (id) => savePattern('document', id),
    textField: 'content',
    fill: fillEditor,
    expectText: expectEditorText,
  },
  {
    name: 'task title',
    alertTitle: 'The title was changed elsewhere',
    seed: (request) => seedTask(request, uniqueText('Conflict')),
    pagePath: (id) => `/tasks/${id}`,
    apiPath: (id) => savePattern('task', id),
    textField: 'title',
    fill: (page, text) => titleField(page).fill(text),
    expectText: (page, text) => expect(titleField(page)).toHaveValue(text),
  },
  {
    name: 'task description',
    alertTitle: 'The description was changed elsewhere',
    seed: (request) => seedTask(request, uniqueText('Conflict')),
    pagePath: (id) => `/tasks/${id}`,
    apiPath: (id) => savePattern('task', id),
    textField: 'description',
    fill: fillEditor,
    expectText: expectEditorText,
  },
  {
    name: 'social post',
    alertTitle: 'This post was changed elsewhere',
    seed: (request) => seedSocialPost(request, uniqueText('Conflict')),
    pagePath: (id) => `/social/${id}`,
    apiPath: (id) =>
      `${API_URL}/workspace/${readWorkspaceId()}/social-post/${id}`,
    textField: 'content',
    fill: (page, text) => postField(page).fill(text),
    expectText: (page, text) => expect(postField(page)).toHaveValue(text),
  },
];

/** Opens a new record, lets someone else change its text, then edits it. */
async function openConflict(
  page: Page,
  request: APIRequestContext,
  form: Form,
  mine = uniqueText('Mine'),
) {
  const id = await form.seed(request);
  const path = form.apiPath(id);
  const theirs = uniqueText('Theirs');
  await page.clock.install();
  await page.goto(form.pagePath(id));
  await expect(saveStatusButton(page, 'Saved')).toBeVisible();
  await writeElsewhere(request, path, { [form.textField]: theirs });
  await form.fill(page, mine);
  await page.clock.fastForward(AUTOSAVE_DELAY_MS);
  await expect(conflictAlert(page, form.alertTitle)).toBeVisible();
  return { id, path, mine, theirs };
}

for (const form of forms) {
  test(`lets the user keep or replace a ${form.name} changed elsewhere`, async ({
    page,
    request,
  }) => {
    const { path, mine } = await openConflict(page, request, form);
    await form.expectText(page, mine);

    const kept = savedResponse(page);
    await keepMine(page, form.alertTitle);
    await kept;

    await expect(conflictAlert(page, form.alertTitle)).toHaveCount(0);
    await page.reload();
    await form.expectText(page, mine);

    const theirs = uniqueText('Theirs again');
    await writeElsewhere(request, path, { [form.textField]: theirs });
    await form.fill(page, uniqueText('Mine again'));
    await page.clock.fastForward(AUTOSAVE_DELAY_MS);
    await loadNewVersion(page, form.alertTitle);

    await form.expectText(page, theirs);
    await expect(conflictAlert(page, form.alertTitle)).toHaveCount(0);
    const saved = savedResponse(page);
    await form.fill(page, `${theirs} and more`);
    await page.clock.fastForward(AUTOSAVE_DELAY_MS);
    await saved;
    await page.reload();
    await form.expectText(page, `${theirs} and more`);
  });
}

test('keeps the text and sends nothing until the user decides', async ({
  page,
  request,
}) => {
  const [form] = forms;
  const { path, mine } = await openConflict(page, request, form!);
  const saves = trackSaves(page, path);

  await editor(page).press('End');
  await editor(page).pressSequentially(' typed on');
  await page.clock.fastForward(AUTOSAVE_DELAY_MS);
  await saveStatusButton(page, CONFLICT_STATUS).click();
  await expect(conflictAlert(page, DOCUMENT_TITLE)).toBeFocused();
  await conflictAlert(page, DOCUMENT_TITLE)
    .getByRole('button', { name: 'Load the new version' })
    .click();
  await page.getByRole('button', { name: 'Keep editing' }).click();

  await expectEditorText(page, `${mine} typed on`);
  expect(saves).toHaveLength(0);

  await page.getByRole('link', { name: 'Documents' }).first().click();
  await expect(page.getByText('Leave without saving?')).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expectEditorText(page, `${mine} typed on`);
});

test('publishes a post only once its conflict is resolved', async ({
  page,
  request,
}) => {
  // Publishing needs a connected account. It is never called.
  await page.route(`${API_URL}/integration/connection`, (route) =>
    route.fulfill({
      json: {
        connections: [
          {
            id: '01900000-0000-7000-8000-0000000000e1',
            provider: 'linkedin',
            status: 'active',
            externalEmail: 'poster@example.com',
            displayName: 'Poster',
          },
        ],
      },
      headers: {
        'access-control-allow-origin': 'http://localhost:3100',
        'access-control-allow-credentials': 'true',
      },
    }),
  );
  const form = forms.find(({ name }) => name === 'social post')!;
  await openConflict(page, request, form);
  const publish = page.getByRole('button', { name: 'Publish' });

  await expect(publish).toBeDisabled();
  await keepMine(page, form.alertTitle);

  await expect(publish).toBeEnabled();
});

test('offers only the published version of a post published elsewhere', async ({
  page,
  request,
}) => {
  const postId = await seedSocialPost(request, uniqueText('Draft'));
  const path = `${API_URL}/workspace/${readWorkspaceId()}/social-post/${postId}`;
  // Publishing for real needs LinkedIn, so the answer of the save is stubbed.
  await page.route(path, (route) =>
    route.request().method() === 'PATCH'
      ? route.fulfill({
          status: 409,
          contentType: 'application/problem+json',
          headers: {
            'access-control-allow-origin': 'http://localhost:3100',
            'access-control-allow-credentials': 'true',
          },
          body: JSON.stringify({
            type: 'https://docs.ragna.io/errors/edit-conflict',
            title: 'Text was changed elsewhere',
            status: 409,
            current: {
              field: 'content',
              text: 'Published text',
              version: 2,
              isReplaceable: false,
            },
          }),
        })
      : route.fallback(),
  );
  await page.clock.install();
  await page.goto(`/social/${postId}`);
  await postField(page).fill('My text');
  await page.clock.fastForward(AUTOSAVE_DELAY_MS);

  const alert = conflictAlert(page, 'This post is no longer a draft');
  await expect(alert).toBeVisible();
  await expect(alert.getByRole('button', { name: 'Keep mine' })).toHaveCount(0);
  await loadNewVersion(page, 'This post is no longer a draft');
  await expect(postField(page)).toHaveValue('Published text');
});

test('holds the user’s text back while an agent run locks the task', async ({
  page,
  request,
}) => {
  const agentId = await seedApprovedAgent(request, uniqueText('Lock agent'));
  const form = forms.find(({ name }) => name === 'task description')!;
  const { path } = await openConflict(page, request, form);
  const started = await request.post(`${path}/runs`, { data: { agentId } });
  expect(started.ok()).toBe(true);
  // The open page learns about the run when the user returns to the tab.
  await returnToTab(page);

  const alert = conflictAlert(page, form.alertTitle);
  await expect(alert).toContainText('once the agent has finished');
  await expect(alert.getByRole('button', { name: 'Keep mine' })).toBeDisabled();
  await expect(
    alert.getByRole('button', { name: 'Load the new version' }),
  ).toBeEnabled();
});
