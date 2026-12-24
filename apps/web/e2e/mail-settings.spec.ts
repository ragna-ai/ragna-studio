import { expect, type Page } from '@playwright/test';
import { stubConnect, stubMailbox } from './autosave/email-stub';
import { test } from './fixtures';

const PAGES = [
  { name: 'Mailbox', path: '/settings/mail' },
  { name: 'Automatic drafts', path: '/settings/mail/drafts' },
  { name: 'Categories', path: '/settings/mail/categories' },
];

function settingsNav(page: Page) {
  return page.getByRole('navigation', { name: 'Settings' });
}

function pageTitle(page: Page, name: string) {
  return page.getByRole('heading', { name, level: 1 });
}

function connectHeading(page: Page) {
  return page.getByRole('heading', { name: 'Connect your mailbox', level: 2 });
}

function button(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true });
}

async function openMailSettings(page: Page, path = '/settings/mail') {
  await page.goto(path);
  // Mail only opens in the private workspace, the worker starts in a shared one.
  await button(page, 'Switch to your private workspace').click();
}

test.describe('mail settings', () => {
  test('lists the three pages and opens each one', async ({ page }) => {
    await stubMailbox(page);
    await openMailSettings(page);
    await expect(
      settingsNav(page).getByText('Mail', { exact: true }),
    ).toBeVisible();

    for (const { name, path } of [...PAGES].reverse()) {
      await settingsNav(page).getByRole('link', { name }).click();

      await expect(page).toHaveURL(new RegExp(`${path}$`));
      await expect(pageTitle(page, name)).toBeVisible();
    }
  });

  test('redirects the old senders address to automatic drafts', async ({
    page,
  }) => {
    await stubMailbox(page);
    await openMailSettings(page, '/settings/mail/senders');

    await expect(page).toHaveURL(/\/settings\/mail\/drafts$/);
    await expect(pageTitle(page, 'Automatic drafts')).toBeVisible();
    await expect(page.getByText('Default draft agent')).toBeVisible();
  });

  test('shows the address, provider and sync state', async ({ page }) => {
    await stubMailbox(page);
    await openMailSettings(page);

    await expect(page.getByText('me@example.com')).toBeVisible();
    await expect(page.getByText('Gmail', { exact: true })).toBeVisible();
    await expect(page.getByText(/Synced /)).toBeVisible();
  });

  test('disconnects only after a confirmation', async ({ page }) => {
    const mailbox = await stubMailbox(page);
    await openMailSettings(page);
    const dialog = page.getByRole('alertdialog', {
      name: 'Disconnect mailbox?',
    });

    await button(page, 'Disconnect').click();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toHaveCount(0);
    expect(mailbox.disconnectRequests).toHaveLength(0);

    await button(page, 'Disconnect').click();
    await dialog.getByRole('button', { name: 'Disconnect mailbox' }).click();

    await expect(connectHeading(page)).toBeVisible();
    expect(mailbox.disconnectRequests).toHaveLength(1);
  });

  test('reconnects the provider whose access expired', async ({ page }) => {
    const requests = await stubConnect(page);
    await stubMailbox(page, {
      account: { integrationId: 'outlook-mail', syncState: 'reauth_required' },
    });
    await openMailSettings(page);
    await expect(
      page.getByText(
        'Outlook access expired. New mail is not synced until you reconnect.',
      ),
    ).toBeVisible();
    await expect(page.getByText('Reconnect needed')).toHaveCount(0);
    await expect(page.getByText(/Synced /)).toHaveCount(0);

    await button(page, 'Reconnect Outlook').click();

    await expect
      .poll(() => requests)
      .toEqual([expect.objectContaining({ integrationId: 'outlook-mail' })]);
  });

  for (const { name, path } of PAGES) {
    test(`offers both providers on ${name} without a mailbox`, async ({
      page,
    }) => {
      await stubMailbox(page, { disconnected: true });
      await openMailSettings(page, path);

      await expect(pageTitle(page, name)).toBeVisible();
      await expect(connectHeading(page)).toBeVisible();
      await expect(button(page, 'Connect Gmail')).toBeVisible();
      await expect(button(page, 'Connect Outlook')).toBeVisible();
    });
  }

  test('shows no connect prompt while the account loads', async ({ page }) => {
    const mailbox = await stubMailbox(page, { disconnected: true });
    const answerAccount = mailbox.holdNextAccount();
    await openMailSettings(page);

    await expect(pageTitle(page, 'Mailbox')).toBeVisible();
    await expect(connectHeading(page)).toHaveCount(0);

    answerAccount();
    await expect(connectHeading(page)).toBeVisible();
  });
});
