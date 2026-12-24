import { expect, type Page } from '@playwright/test';
import type { EmailCategory } from '../app/features/email/types';
import { ALPHA, stubMailbox, toDraft } from './autosave/email-stub';
import { test } from './fixtures';

const API_URL = 'http://localhost:3110';
const WEB_URL = 'http://localhost:3100';
const OAUTH_URL = 'https://oauth.example.com/authorize';

const CATEGORY: EmailCategory = {
  id: '01900000-0000-7000-8000-0000000000f1',
  accountId: 'stub-account',
  name: 'Invoices',
  description: 'Bills',
  color: '#336699',
  autoDraft: false,
  createdAt: '2026-01-01T12:00:00.000Z',
  updatedAt: '2026-01-01T12:00:00.000Z',
};

test.use({ viewport: { width: 1440, height: 900 } });

function mailNav(page: Page) {
  return page.getByRole('navigation', { name: 'Mail navigation' });
}

function searchField(page: Page) {
  return page.getByRole('textbox', { name: 'Search mail' });
}

function filterButton(page: Page) {
  return page.getByRole('button', { name: 'Filter', exact: true });
}

function showDraftsButton(page: Page) {
  return page.getByRole('button', { name: 'Show drafts' });
}

async function openMail(page: Page, path = '/mail') {
  await page.goto(path);
  // Mail only opens in the private workspace, the worker starts in a shared one.
  await page
    .getByRole('button', { name: 'Switch to your private workspace' })
    .click();
}

/** Records every connect request and keeps the browser on the page instead of leaving for the provider. */
async function stubConnect(page: Page): Promise<unknown[]> {
  const requests: unknown[] = [];
  await page.route(`${API_URL}/integration/connect`, (route) => {
    requests.push(route.request().postDataJSON());
    return route.fulfill({
      json: { url: OAUTH_URL },
      headers: {
        'access-control-allow-origin': WEB_URL,
        'access-control-allow-credentials': 'true',
      },
    });
  });
  // A 204 answers a navigation without leaving the current page.
  await page.route(OAUTH_URL, (route) => route.fulfill({ status: 204 }));
  return requests;
}

test.describe('mail states', () => {
  test('opens Drafts from the prompt while agent drafts wait', async ({
    page,
  }) => {
    await stubMailbox(page, { draftOrigin: 'ai' });
    await openMail(page);
    await expect(
      page.getByText('2 agent drafts are waiting for your review.'),
    ).toBeVisible();

    await showDraftsButton(page).click();

    await expect(page).toHaveURL(/folder=drafts/);
    await expect(
      page.getByText('2 agent drafts are waiting for your review.'),
    ).toBeVisible();
    await expect(showDraftsButton(page)).toHaveCount(0);
  });

  test('offers no drafts button without agent drafts', async ({ page }) => {
    await stubMailbox(page);
    await openMail(page);

    await expect(
      page.getByText('Select a conversation to read it.'),
    ).toBeVisible();
    await expect(showDraftsButton(page)).toHaveCount(0);
  });

  test('leaves the reading pane without a prompt for an empty folder', async ({
    page,
  }) => {
    await stubMailbox(page, { threads: [], drafts: [] });
    await openMail(page);

    await expect(page.getByText('No emails here.')).toBeVisible();
    await expect(page.getByText('No conversation open')).toHaveCount(0);
  });

  test('holds back search, filter and categories during the first sync', async ({
    page,
  }) => {
    await stubMailbox(page, {
      threads: [],
      drafts: [],
      categories: [CATEGORY],
      account: { lastSyncedAt: null },
    });
    await openMail(page);

    await expect(page.getByText('Syncing your mailbox…')).toBeVisible();
    await expect(searchField(page)).toBeDisabled();
    await expect(filterButton(page)).toBeDisabled();
    await expect(
      mailNav(page).getByRole('button', { name: 'Inbox' }),
    ).toBeVisible();
    await expect(mailNav(page).getByText(CATEGORY.name)).toHaveCount(0);
    await expect(page.getByText('No conversation open')).toHaveCount(0);
  });

  test('keeps the mail usable after a sync error', async ({ page }) => {
    await stubMailbox(page, {
      categories: [CATEGORY],
      account: { syncState: 'error' },
    });
    await openMail(page);

    await expect(searchField(page)).toBeEnabled();
    await expect(filterButton(page)).toBeEnabled();
    await expect(mailNav(page).getByText(CATEGORY.name)).toBeVisible();
    await page.getByRole('button', { name: ALPHA.subject }).click();
    await expect(page).toHaveURL(new RegExp(`/mail/${ALPHA.threadId}`));
  });

  test('reconnects the right provider from the banner', async ({ page }) => {
    const requests = await stubConnect(page);
    await stubMailbox(page, {
      drafts: [toDraft(ALPHA)],
      account: { integrationId: 'outlook-mail', syncState: 'reauth_required' },
    });
    await openMail(page);
    await expect(
      page.getByText('Outlook access expired. Reconnect to resume syncing.'),
    ).toBeVisible();
    await expect(page.locator('[data-sonner-toast]')).toHaveCount(0);

    await page.getByRole('button', { name: 'Reconnect Outlook' }).click();

    await expect
      .poll(() => requests)
      .toEqual([expect.objectContaining({ integrationId: 'outlook-mail' })]);
  });

  for (const [button, other, integrationId] of [
    ['Connect Gmail', 'Connect Outlook', 'gmail'],
    ['Connect Outlook', 'Connect Gmail', 'outlook-mail'],
  ] as const) {
    test(`starts the connection with ${button}`, async ({ page }) => {
      const requests = await stubConnect(page);
      await stubMailbox(page, { disconnected: true });
      await openMail(page);
      await expect(
        page.getByRole('heading', { name: 'Connect your mailbox' }),
      ).toBeVisible();

      await page.getByRole('button', { name: button }).click();

      await expect
        .poll(() => requests)
        .toEqual([expect.objectContaining({ integrationId })]);
      await expect(page.getByRole('button', { name: button })).toBeDisabled();
      await expect(page.getByRole('button', { name: other })).toBeDisabled();
    });
  }
});
