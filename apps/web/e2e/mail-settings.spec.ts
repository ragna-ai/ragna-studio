import { expect, type Page } from '@playwright/test';
import type { EmailCategory } from '../app/features/email/types';
import { stubConnect, stubMailbox } from './autosave/email-stub';
import { test } from './fixtures';

const PAGES = [
  { name: 'Mailbox', path: '/settings/mail' },
  { name: 'Automatic drafts', path: '/settings/mail/drafts' },
  { name: 'Categories', path: '/settings/mail/categories' },
];

const AGENT_ID = '01900000-0000-7000-8000-0000000000d1';
const NO_AGENT_WARNING =
  'Choose an agent. Until then, no drafts are created automatically.';

function category(name: string, autoDraft: boolean): EmailCategory {
  return {
    id: name,
    accountId: 'stub-account',
    name,
    description: '',
    color: '#000000',
    autoDraft,
    createdAt: '2026-01-01T12:00:00.000Z',
    updatedAt: '2026-01-01T12:00:00.000Z',
  };
}

async function stubAgents(page: Page) {
  await page.route(/\/workspace\/[^/]+\/agent\?/, (route) =>
    route.fulfill({
      json: { agents: [{ id: AGENT_ID, name: 'Inbox Agent' }] },
      headers: {
        'access-control-allow-origin': 'http://localhost:3100',
        'access-control-allow-credentials': 'true',
      },
    }),
  );
}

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
    await expect(page.getByText('Draft for these categories')).toBeVisible();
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

  test('saves the chosen draft agent and drops the warning', async ({
    page,
  }) => {
    await stubAgents(page);
    const mailbox = await stubMailbox(page);
    await openMailSettings(page, '/settings/mail/drafts');
    await expect(page.getByText(NO_AGENT_WARNING)).toBeVisible();

    await page.getByRole('combobox', { name: 'Agent' }).click();
    await page.getByRole('option', { name: 'Inbox Agent' }).click();

    await expect(page.getByText(NO_AGENT_WARNING)).toHaveCount(0);
    await expect(page.getByRole('combobox', { name: 'Agent' })).toHaveText(
      'Inbox Agent',
    );
    expect(mailbox.settingsPatches).toEqual([{ defaultAgentId: AGENT_ID }]);
  });

  test('names the categories with drafts and links to Categories', async ({
    page,
  }) => {
    await stubMailbox(page, {
      categories: [
        category('To respond', true),
        category('Newsletters', false),
        category('Invoices', true),
      ],
    });
    await openMailSettings(page, '/settings/mail/drafts');
    await expect(page.getByText('To respond, Invoices')).toBeVisible();

    await page.getByRole('link', { name: 'Edit categories' }).click();

    await expect(pageTitle(page, 'Categories')).toBeVisible();
  });

  test('says when no category gets drafts', async ({ page }) => {
    await stubMailbox(page, { categories: [category('Newsletters', false)] });
    await openMailSettings(page, '/settings/mail/drafts');

    await expect(page.getByText('None yet')).toBeVisible();
  });

  test('adds and removes an auto-draft sender', async ({ page }) => {
    const mailbox = await stubMailbox(page);
    await openMailSettings(page, '/settings/mail/drafts');
    const input = page.getByRole('textbox', {
      name: 'Always draft for these senders',
    });

    await input.fill('ada@example.com');
    await button(page, 'Add').click();

    await expect(
      page.getByRole('listitem').filter({ hasText: 'ada@example.com' }),
    ).toBeVisible();
    await expect(input).toHaveValue('');
    await expect(input).toBeFocused();
    expect(mailbox.addedSenders).toEqual(['ada@example.com']);

    await button(page, 'Remove ada@example.com').click();

    await expect(button(page, 'Remove ada@example.com')).toHaveCount(0);
    await expect(input).toBeFocused();
  });

  test('explains a wrong or duplicate sender at the field', async ({
    page,
  }) => {
    const mailbox = await stubMailbox(page, { senders: ['ada@example.com'] });
    await openMailSettings(page, '/settings/mail/drafts');
    await expect(button(page, 'Remove ada@example.com')).toBeVisible();
    const input = page.getByRole('textbox', {
      name: 'Always draft for these senders',
    });
    const invalid = page.getByText(
      'Enter a full email address, like name@company.com.',
    );
    const duplicate = page.getByText('This address is already on the list.');

    await input.fill('bob@web');
    await input.press('Enter');
    await expect(invalid).toBeVisible();

    await input.fill('ADA@example.com');
    await expect(invalid).toHaveCount(0);
    await input.press('Enter');
    await expect(duplicate).toBeVisible();

    await input.fill('bob@example.com');
    await expect(duplicate).toHaveCount(0);
    expect(mailbox.addedSenders).toEqual([]);
  });
});
