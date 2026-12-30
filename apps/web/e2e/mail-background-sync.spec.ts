import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import {
  ALPHA,
  BRAVO,
  stubMailbox,
  toDetail,
  toSummary,
} from './autosave/email-stub';
import { typeInEditor } from './autosave/helpers';
import { test } from './fixtures';

const IDLE_POLL_MS = 60_000;
const SYNC_FAILED = 'Failed to sync your mailbox. Try again in a moment.';

test.use({ viewport: { width: 1440, height: 900 } });

async function openMail(page: Page, path = '/mail') {
  await page.clock.install();
  await page.goto(path);
  // Mail only opens in the private workspace, the worker starts in a shared one.
  await page
    .getByRole('button', { name: 'Switch to your private workspace' })
    .click();
}

function row(page: Page, subject: string) {
  return page.getByRole('button', { name: subject });
}

function refreshButton(page: Page) {
  return page.getByRole('button', { name: 'Check for new mail' });
}

test.describe('mail background sync', () => {
  test('shows new mail after each background sync, without a click', async ({
    page,
  }) => {
    const mailbox = await stubMailbox(page, { threads: [], drafts: [] });
    await openMail(page);
    await expect(page.getByText('No emails here.')).toBeVisible();

    mailbox.finishSync({ threads: [toSummary(ALPHA)] });
    await page.clock.runFor(IDLE_POLL_MS);
    await expect(row(page, ALPHA.subject)).toBeVisible();

    mailbox.finishSync({ threads: [toSummary(BRAVO), toSummary(ALPHA)] });
    await page.clock.runFor(IDLE_POLL_MS);
    await expect(row(page, BRAVO.subject)).toBeVisible();
  });

  test('adds a reply to the open conversation', async ({ page }) => {
    const mailbox = await stubMailbox(page, { drafts: [] });
    await openMail(page, `/mail/${ALPHA.threadId}`);
    await expect(
      page.getByRole('heading', { name: ALPHA.subject }),
    ).toBeVisible();

    const detail = toDetail(ALPHA);
    const [message] = detail.messages;
    if (!message) throw new Error('The stubbed conversation has no message');
    const answer = {
      ...message,
      id: 'answer',
      from: { email: 'late@example.com', name: 'Late Answer' },
    };
    mailbox.finishSync({
      details: [{ ...detail, messages: [message, answer] }],
    });
    await page.clock.runFor(IDLE_POLL_MS);

    await expect(page.getByText('Late Answer').first()).toBeVisible();
  });

  test('keeps a draft open when the conversation cannot be refreshed', async ({
    page,
  }) => {
    const mailbox = await stubMailbox(page);
    await openMail(page, `/mail/${ALPHA.threadId}`);
    await typeInEditor(page, 'Still here');

    mailbox.failThreadLoads();
    mailbox.finishSync({});
    const failedRefresh = page.waitForResponse(
      (response) =>
        response.url().endsWith(`/email/thread/${ALPHA.threadId}`) &&
        response.status() === 400,
    );
    await page.clock.runFor(IDLE_POLL_MS);
    await failedRefresh;
    // The query library retries once before it reports the error.
    await page.clock.runFor(5000);

    await expect(page.getByText('Still here')).toBeVisible();
  });

  test('shows a failed background sync in the sidebar only', async ({
    page,
  }) => {
    const mailbox = await stubMailbox(page);
    await openMail(page);
    await expect(refreshButton(page)).toBeEnabled();
    await expect(page.getByText('Sync error')).toHaveCount(0);

    mailbox.finishSync({ syncState: 'syncing' });
    await page.clock.runFor(IDLE_POLL_MS);
    await expect(page.getByRole('button', { name: 'Syncing…' })).toBeDisabled();
    mailbox.finishSync({ syncState: 'error' });
    await page.clock.runFor(3000);

    await expect(page.getByText('Sync error')).toBeVisible();
    await expect(page.getByText(SYNC_FAILED)).toHaveCount(0);

    mailbox.finishSync({ syncState: 'syncing' });
    await page.clock.runFor(IDLE_POLL_MS);
    await expect(page.getByRole('button', { name: 'Syncing…' })).toBeDisabled();
    await expect(page.getByText('Sync error')).toBeVisible();

    mailbox.finishSync({});
    await page.clock.runFor(3000);
    await expect(page.getByText('Sync error')).toHaveCount(0);
  });

  test('reports a failed sync the user started', async ({ page }) => {
    const mailbox = await stubMailbox(page);
    await openMail(page);
    await refreshButton(page).click();
    await expect(page.getByRole('button', { name: 'Syncing…' })).toBeDisabled();

    mailbox.finishSync({ syncState: 'syncing' });
    const syncingRead = page.waitForResponse(async (response) => {
      if (!response.url().endsWith('/email/account')) return false;
      const body = await response.text();
      return body.includes('"syncing"');
    });
    await page.clock.runFor(3000);
    await syncingRead;
    mailbox.finishSync({ syncState: 'error' });
    await page.clock.runFor(3000);

    await expect(page.getByText(SYNC_FAILED)).toBeVisible();
    await expect(page.getByText('Sync error')).toBeVisible();
  });

  test('reports a failure that no poll saw running', async ({ page }) => {
    const mailbox = await stubMailbox(page);
    await openMail(page);
    await refreshButton(page).click();
    await expect(page.getByRole('button', { name: 'Syncing…' })).toBeDisabled();

    mailbox.finishSync({ syncState: 'error' });
    await page.clock.runFor(3000);
    await expect(page.getByText('Sync error')).toBeVisible();
    await page.clock.runFor(IDLE_POLL_MS);

    await expect(page.getByText(SYNC_FAILED)).toBeVisible();
  });
});
