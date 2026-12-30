import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { test } from '../fixtures';
import { ALPHA, BRAVO, stubMailbox } from './email-stub';
import type { StubThread } from './email-stub';
import {
  AUTOSAVE_DELAY_MS,
  AUTOSAVE_MAX_WAIT_MS,
  typeInEditor,
} from './helpers';

const LEAVE_QUESTION = 'Leave without saving?';
const SAVE_ERROR = 'Could not save your changes.';

async function openMail(page: Page, thread: StubThread, query = '') {
  await page.goto(`/mail/${thread.threadId}${query}`);
  // Mail only opens in the private workspace, the worker starts in a shared one.
  await page
    .getByRole('button', { name: 'Switch to your private workspace' })
    .click();
  await expectDraftReady(page, thread);
}

/** A reply opens with the cursor in its text. Typing before that would land in the wrong field. */
async function expectDraftReady(page: Page, thread: StubThread) {
  await expect(subjectField(page)).toHaveValue(thread.draftSubject);
  await expect(editorBody(page)).toBeFocused();
}

async function openThread(page: Page, thread: StubThread) {
  await page.getByRole('listitem').filter({ hasText: thread.subject }).click();
  await expect(page).toHaveURL(new RegExp(`/mail/${thread.threadId}`));
}

function subjectField(page: Page) {
  return page.getByPlaceholder('Subject');
}

function editorBody(page: Page) {
  return page.locator('[contenteditable="true"]');
}

function composerDiscardButton(page: Page) {
  return page.locator('form').getByRole('button', { name: 'Discard' });
}

function discardAnswered(page: Page) {
  return page.waitForResponse((response) =>
    response.url().endsWith('/discard'),
  );
}

/** Changes only the query of the open address, as browser history would. */
async function changeQuery(page: Page, path: string) {
  await page.evaluate((nextPath) => {
    history.pushState(history.state, '', nextPath);
    dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
  }, path);
}

test('saves each draft to its own thread after switching between threads', async ({
  page,
}) => {
  const mailbox = await stubMailbox(page);
  await page.clock.install();
  await openMail(page, ALPHA);

  await openThread(page, BRAVO);
  await expect(subjectField(page)).toHaveValue(BRAVO.draftSubject);
  // Both threads are cached now, so no spinner unmounts the composer.
  await openThread(page, ALPHA);
  await typeInEditor(page, 'more ');
  await page.clock.fastForward(AUTOSAVE_DELAY_MS);

  await expect.poll(() => mailbox.patches.length).toBe(1);
  expect(mailbox.patches[0]?.draftId).toBe(ALPHA.draftId);
  expect(mailbox.patches[0]?.body.subject).toBe(ALPHA.draftSubject);
  expect(mailbox.patches[0]?.body.to).toEqual([
    { email: ALPHA.recipient, name: null },
  ]);
  expect(mailbox.patches[0]?.body.text).toContain(ALPHA.body);
});

test('saves unsaved edits when opening another thread', async ({ page }) => {
  const mailbox = await stubMailbox(page);
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await page.clock.install();
  await openMail(page, ALPHA);

  await typeInEditor(page, 'typed last ');
  await openThread(page, BRAVO);

  await expect
    .poll(() => mailbox.patches[0]?.body.text)
    .toContain('typed last');
  expect(mailbox.patches[0]?.draftId).toBe(ALPHA.draftId);
  expect(pageErrors).toEqual([]);
});

test('saves unsaved edits when the composer closes without a navigation', async ({
  page,
  context,
}) => {
  const mailbox = await stubMailbox(page);
  await page.clock.install();
  await openMail(page, ALPHA);
  // Makes the draft list stale, so reconnecting reads it again.
  await page.clock.fastForward('01:00');

  await typeInEditor(page, 'typed last ');
  mailbox.markGenerating(ALPHA.draftId);
  await context.setOffline(true);
  await context.setOffline(false);

  await expect(editorBody(page)).toHaveCount(0);
  await expect
    .poll(() => mailbox.patches[0]?.body.text)
    .toContain('typed last');
  // A timer save sends false, so this one came from the unmount.
  expect(mailbox.patches[0]?.body.flush).toBe(true);
});

test('shows and saves the latest edits when returning while a save runs', async ({
  page,
}) => {
  const mailbox = await stubMailbox(page);
  await page.clock.install();
  await openMail(page, ALPHA);
  const releaseSave = mailbox.holdNextSave();

  await typeInEditor(page, 'first ');
  await page.clock.fastForward(AUTOSAVE_DELAY_MS);
  await expect.poll(() => mailbox.patches.length).toBe(1);
  await page.keyboard.type('second ');
  await openThread(page, BRAVO);
  await expect(subjectField(page)).toHaveValue(BRAVO.draftSubject);
  await openThread(page, ALPHA);
  releaseSave();

  await expect(editorBody(page)).toContainText('first second');
  await expect.poll(() => mailbox.patches.length).toBe(2);
  expect(mailbox.patches[1]?.draftId).toBe(ALPHA.draftId);
  expect(mailbox.patches[1]?.body.text).toContain('first second');
});

test('shows the saved draft when a thread is opened again', async ({
  page,
}) => {
  const mailbox = await stubMailbox(page);
  await page.clock.install();
  await openMail(page, ALPHA);
  const releaseSave = mailbox.holdNextSave();

  await subjectField(page).fill('Newer subject');
  await page.clock.fastForward(AUTOSAVE_DELAY_MS);
  await expect.poll(() => mailbox.patches.length).toBe(1);
  await openThread(page, BRAVO);
  await expect(subjectField(page)).toHaveValue(BRAVO.draftSubject);
  const saved = page.waitForResponse(
    (response) => response.request().method() === 'PATCH',
  );
  releaseSave();
  await saved;
  await openThread(page, ALPHA);

  await expect(subjectField(page)).toHaveValue('Newer subject');
});

test('asks before opening another thread when the draft cannot be saved', async ({
  page,
}) => {
  await stubMailbox(page);
  await page.clock.install();
  await openMail(page, ALPHA);
  const tooLong = 'x'.repeat(1001);

  await subjectField(page).fill(tooLong);
  await page.getByRole('listitem').filter({ hasText: BRAVO.subject }).click();
  await expect(page.getByText(LEAVE_QUESTION)).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();

  await expect(page).toHaveURL(new RegExp(`/mail/${ALPHA.threadId}$`));
  await expect(subjectField(page)).toHaveValue(tooLong);
});

test('neither asks nor saves when only the query changes', async ({ page }) => {
  const mailbox = await stubMailbox(page);
  await page.clock.install();
  await openMail(page, ALPHA);
  const filtered = (flag: string) =>
    page.waitForRequest((request) => request.url().includes(`${flag}=true`));

  await subjectField(page).fill('Still typing');
  const unreadApplied = filtered('unreadOnly');
  await changeQuery(page, `/mail/${ALPHA.threadId}?unread=1`);
  await unreadApplied;
  expect(mailbox.patches).toHaveLength(0);

  await subjectField(page).fill('x'.repeat(1001));
  const starredApplied = filtered('starredOnly');
  await changeQuery(page, `/mail/${ALPHA.threadId}?starred=1`);
  await starredApplied;
  await expect(page.getByText(LEAVE_QUESTION)).toHaveCount(0);
});

test('shows the last saved draft after leaving with a failed save', async ({
  page,
}) => {
  const mailbox = await stubMailbox(page);
  await page.clock.install();
  await openMail(page, ALPHA);
  const saved = page.waitForResponse(
    (response) => response.request().method() === 'PATCH',
  );
  await subjectField(page).fill('Saved subject');
  await page.clock.fastForward(AUTOSAVE_DELAY_MS);
  await saved;

  mailbox.failNextSave();
  await subjectField(page).fill('Lost subject');
  await page.clock.fastForward(AUTOSAVE_DELAY_MS);
  await expect(page.getByText(SAVE_ERROR)).toBeVisible();
  await page.getByRole('listitem').filter({ hasText: BRAVO.subject }).click();
  await page.getByRole('button', { name: 'Leave', exact: true }).click();
  await expect(subjectField(page)).toHaveValue(BRAVO.draftSubject);
  await openThread(page, ALPHA);

  await expect(subjectField(page)).toHaveValue('Saved subject');
});

test('shows the last saved standalone draft after leaving with a failed save', async ({
  page,
}) => {
  const mailbox = await stubMailbox(page);
  await page.clock.install();
  await openMail(page, ALPHA);
  await page.goto(`/mail/draft/${ALPHA.draftId}`);
  await expectDraftReady(page, ALPHA);
  const saved = page.waitForResponse(
    (response) => response.request().method() === 'PATCH',
  );
  await subjectField(page).fill('Saved subject');
  await page.clock.fastForward(AUTOSAVE_DELAY_MS);
  await saved;

  mailbox.failNextSave();
  await subjectField(page).fill('Lost subject');
  await page.clock.fastForward(AUTOSAVE_DELAY_MS);
  await expect(page.getByText(SAVE_ERROR)).toBeVisible();
  await page.getByRole('link', { name: 'Docs' }).click();
  await page.getByRole('button', { name: 'Leave', exact: true }).click();
  await expect(page).toHaveURL(/\/document$/);
  await page.goBack();

  await expect(subjectField(page)).toHaveValue('Saved subject');
});

const DISCARD_WAYS = [
  {
    way: 'the composer button',
    query: '',
    discard: (page: Page) => composerDiscardButton(page).click(),
  },
  {
    way: 'the drafts list',
    query: '?folder=drafts',
    discard: async (page: Page) => {
      const row = page
        .getByRole('listitem')
        .filter({ hasText: ALPHA.draftSubject });
      // The row action only takes clicks while the row is hovered.
      await row.hover();
      await row.getByRole('button', { name: 'Discard' }).click();
    },
  },
  {
    way: 'replacing it with a forward',
    query: '',
    discard: async (page: Page) => {
      await page.getByRole('button', { name: 'Forward', exact: true }).click();
      await page
        .getByRole('alertdialog')
        .getByRole('button', { name: 'Discard' })
        .click();
    },
  },
];

for (const { way, query, discard } of DISCARD_WAYS) {
  test(`removes a draft at once and saves nothing when discarded through ${way}`, async ({
    page,
  }) => {
    const mailbox = await stubMailbox(page);
    await page.clock.install();
    await openMail(page, ALPHA, query);
    const answerDiscard = mailbox.holdNextDiscard();

    await typeInEditor(page, 'unsaved ');
    await discard(page);
    await expect(page.getByText('unsaved')).toHaveCount(0);
    const answered = discardAnswered(page);
    answerDiscard();
    await answered;
    await page.clock.fastForward(AUTOSAVE_MAX_WAIT_MS);

    expect(mailbox.patches).toHaveLength(0);
    await expect(page.getByText(SAVE_ERROR)).toHaveCount(0);
  });
}

test('brings the draft back and keeps saving when discarding fails', async ({
  page,
}) => {
  const mailbox = await stubMailbox(page);
  await page.clock.install();
  await openMail(page, ALPHA);
  mailbox.failNextDiscard();

  const answered = discardAnswered(page);
  await composerDiscardButton(page).click();
  await answered;
  await expect(page.getByText('Failed to discard draft')).toBeVisible();
  await expect(editorBody(page)).toContainText(ALPHA.body);
  await typeInEditor(page, 'after failure ');
  await page.clock.fastForward(AUTOSAVE_DELAY_MS);

  await expect
    .poll(() => mailbox.patches.at(-1)?.body.text)
    .toContain('after failure');
});

test('keeps a discarded draft away when a running save succeeds', async ({
  page,
}) => {
  const mailbox = await stubMailbox(page);
  await page.clock.install();
  await openMail(page, ALPHA);
  const answerSave = mailbox.holdNextSave();
  const answerDiscard = mailbox.holdNextDiscard();

  await typeInEditor(page, 'in flight ');
  await page.clock.fastForward(AUTOSAVE_DELAY_MS);
  await expect.poll(() => mailbox.patches.length).toBe(1);
  await composerDiscardButton(page).click();
  const saved = page.waitForResponse(
    (response) => response.request().method() === 'PATCH',
  );
  answerSave();
  await saved;

  await expect(editorBody(page)).toHaveCount(0);
  const answered = discardAnswered(page);
  answerDiscard();
  await answered;
  await expect(editorBody(page)).toHaveCount(0);
  expect(mailbox.patches).toHaveLength(1);
});

test('shows no error when a running save is rejected after the discard', async ({
  page,
}) => {
  const mailbox = await stubMailbox(page);
  await page.clock.install();
  await openMail(page, ALPHA, '?folder=drafts');
  const answerSave = mailbox.holdNextSave();

  await typeInEditor(page, 'in flight ');
  await page.clock.fastForward(AUTOSAVE_DELAY_MS);
  await expect.poll(() => mailbox.patches.length).toBe(1);
  const answered = discardAnswered(page);
  await DISCARD_WAYS[1]?.discard(page);
  await answered;
  const rejected = page.waitForResponse(
    (response) => response.request().method() === 'PATCH',
  );
  answerSave();
  await rejected;

  await expect(editorBody(page)).toHaveCount(0);
  await expect(page.getByText(SAVE_ERROR)).toHaveCount(0);
});
