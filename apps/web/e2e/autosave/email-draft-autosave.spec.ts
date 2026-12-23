import { expect, type Page } from '@playwright/test';
import { test } from '../fixtures';
import { ALPHA, BRAVO, stubMailbox, type StubThread } from './email-stub';
import { AUTOSAVE_DELAY_MS, typeInEditor } from './helpers';

const LEAVE_QUESTION = 'Leave without saving?';

async function openMail(page: Page, thread: StubThread) {
  await page.goto(`/mail/${thread.threadId}`);
  // Mail only opens in the private workspace, the worker starts in a shared one.
  await page
    .getByRole('button', { name: 'Switch to your private workspace' })
    .click();
  await expect(subjectField(page)).toHaveValue(thread.draftSubject);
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
