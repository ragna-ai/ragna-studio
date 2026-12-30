import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';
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

test.describe('mail categories', () => {
  const categories = [
    category('anfragen', false),
    category('Invoices', false),
    category('Newsletters', false),
  ];

  async function openCategories(page: Page) {
    const mailbox = await stubMailbox(page, { categories });
    await openMailSettings(page, '/settings/mail/categories');
    await expect(button(page, 'Rename Invoices')).toBeVisible();
    return mailbox;
  }

  function nameInput(page: Page, name: string) {
    return page.getByRole('textbox', { name: `Rename ${name}` });
  }

  function draftSwitch(page: Page, name: string) {
    return page.getByRole('switch', { name: `Draft replies for ${name}` });
  }

  function box(page: Page, name: string) {
    return page
      .getByRole('listitem')
      .filter({ has: button(page, `Rename ${name}`) });
  }

  test('renames with Enter and with blur, trimmed', async ({ page }) => {
    const mailbox = await openCategories(page);

    await button(page, 'Rename Invoices').click();
    await nameInput(page, 'Invoices').fill('  Bills ');
    await nameInput(page, 'Invoices').press('Enter');
    await expect(button(page, 'Rename Bills')).toBeFocused();

    await button(page, 'Rename Newsletters').click();
    await nameInput(page, 'Newsletters').fill('Reading ');
    await nameInput(page, 'Newsletters').blur();
    await expect(button(page, 'Rename Reading')).toBeVisible();

    await expect
      .poll(() => mailbox.categoryRequests.map((request) => request.body))
      .toEqual([{ name: 'Bills' }, { name: 'Reading' }]);
  });

  test('keeps the old name on Escape and on an empty name', async ({
    page,
  }) => {
    const mailbox = await openCategories(page);

    await button(page, 'Rename Invoices').click();
    await nameInput(page, 'Invoices').fill('Bills');
    await nameInput(page, 'Invoices').press('Escape');
    await expect(button(page, 'Rename Invoices')).toBeFocused();

    await button(page, 'Rename Invoices').click();
    await nameInput(page, 'Invoices').fill('  ');
    await nameInput(page, 'Invoices').press('Enter');
    await expect(button(page, 'Rename Invoices')).toBeFocused();
    expect(mailbox.categoryRequests).toEqual([]);
  });

  test('keeps the field open on a used name', async ({ page }) => {
    const mailbox = await openCategories(page);
    const input = nameInput(page, 'Invoices');
    const used = page.getByText('This name is already used.');

    await button(page, 'Rename Invoices').click();
    await input.fill(' newsletters ');
    await input.press('Enter');
    await expect(used).toBeVisible();
    await input.blur();
    await expect(input).toBeVisible();
    await expect(input).not.toBeFocused();
    expect(mailbox.categoryRequests).toEqual([]);

    await input.fill('Bills');
    await expect(used).toHaveCount(0);
  });

  test('lets a name change only its capitals', async ({ page }) => {
    const mailbox = await openCategories(page);

    await button(page, 'Rename anfragen').click();
    await nameInput(page, 'anfragen').fill('Anfragen');
    await nameInput(page, 'anfragen').press('Enter');

    await expect
      .poll(() => mailbox.categoryRequests.map((request) => request.body))
      .toEqual([{ name: 'Anfragen' }]);
  });

  test('takes back a refused rename and a refused switch', async ({ page }) => {
    const mailbox = await openCategories(page);
    const failed = page.getByText('Failed to update category');

    mailbox.failNextCategorySave();
    await button(page, 'Rename Invoices').click();
    await nameInput(page, 'Invoices').fill('Bills');
    await nameInput(page, 'Invoices').press('Enter');
    await expect(failed).toBeVisible();
    await expect(button(page, 'Rename Invoices')).toBeVisible();

    mailbox.failNextCategorySave();
    await draftSwitch(page, 'Invoices').click();
    await expect.poll(() => mailbox.categoryRequests).toHaveLength(2);
    await expect(draftSwitch(page, 'Invoices')).not.toBeChecked();
  });

  test('saves a chosen colour', async ({ page }) => {
    const mailbox = await openCategories(page);

    await button(page, 'Change colour of Invoices').click();
    // The stored colour is none of the offered ones.
    await expect(page.getByRole('radio')).toHaveCount(7);
    await expect(page.getByRole('radio', { checked: true })).toHaveCount(0);
    await page.getByRole('radio', { name: 'Plum' }).click();

    await expect(page.getByRole('radio')).toHaveCount(0);
    await expect
      .poll(() => mailbox.categoryRequests.map((request) => request.body))
      .toEqual([{ color: '#7E4F85' }]);
  });

  test('adds a category with one request', async ({ page }) => {
    const mailbox = await openCategories(page);

    await button(page, 'Add category').click();
    const newBox = page
      .getByRole('listitem')
      .filter({ has: page.getByRole('textbox', { name: 'Category name' }) });
    const name = newBox.getByRole('textbox', { name: 'Category name' });
    await expect(name).toBeFocused();
    await expect(button(page, 'Add category').first()).toBeDisabled();

    await newBox
      .getByRole('textbox', { name: 'Description' })
      .fill('Money matters');
    await newBox.getByRole('button', { name: 'Change colour' }).click();
    await page.getByRole('radio', { name: 'Clay' }).click();
    await newBox.getByRole('switch', { name: 'Draft replies' }).click();
    await name.fill(' Bills ');
    await name.press('Enter');

    await expect(button(page, 'Rename Bills')).toBeFocused();
    await expect(
      page.getByRole('textbox', { name: 'Category name' }),
    ).toHaveCount(0);
    expect(mailbox.categoryRequests).toEqual([
      {
        method: 'POST',
        body: {
          name: 'Bills',
          description: 'Money matters',
          color: '#9C4A2A',
          autoDraft: true,
        },
      },
    ]);
  });

  test('sends nothing for a cancelled or nameless category', async ({
    page,
  }) => {
    const mailbox = await openCategories(page);
    const name = page.getByRole('textbox', { name: 'Category name' });

    await button(page, 'Add category').click();
    await name.press('Enter');
    await expect(page.getByText('Enter a name.')).toBeVisible();
    await expect(name).toBeFocused();
    await name.press('Escape');
    await expect(name).toHaveCount(0);
    await expect(button(page, 'Add category')).toBeFocused();

    await button(page, 'Add category').click();
    await name.fill('Bills');
    await button(page, 'Cancel').click();
    await expect(name).toHaveCount(0);
    await expect(button(page, 'Add category')).toBeFocused();
    expect(mailbox.categoryRequests).toEqual([]);
  });

  test('says when a description is saved', async ({ page }) => {
    await page.clock.install();
    await openCategories(page);
    const description = page.getByRole('textbox', {
      name: 'Description of Invoices',
    });
    await expect(page.getByText('Saved', { exact: true })).toHaveCount(0);

    await description.fill('Money matters');
    await page.clock.runFor(2000);

    await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  });

  test('offers a retry in the box whose save failed', async ({ page }) => {
    await page.clock.install();
    const mailbox = await openCategories(page);
    mailbox.failNextCategorySave();

    await page
      .getByRole('textbox', { name: 'Description of Invoices' })
      .fill('Money matters');
    await page.clock.runFor(2000);

    const retry = 'Not saved. Click to retry.';
    await expect(
      box(page, 'Invoices').getByRole('button', { name: retry }),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: retry })).toHaveCount(1);
    await expect(page.getByText('Saved', { exact: true })).toHaveCount(0);
    await expect(page.getByText('Saving…')).toHaveCount(0);
  });

  test('deletes after a confirmation and moves the focus', async ({ page }) => {
    const mailbox = await openCategories(page);
    const dialog = page.getByRole('alertdialog', {
      name: 'Delete “Invoices”?',
    });

    await button(page, 'Delete Invoices').click();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toHaveCount(0);
    expect(mailbox.categoryRequests).toEqual([]);

    await button(page, 'Delete Invoices').click();
    await dialog.getByRole('button', { name: 'Delete category' }).click();
    await expect(button(page, 'Rename Invoices')).toHaveCount(0);
    await expect(button(page, 'Rename Newsletters')).toBeFocused();

    for (const name of ['Newsletters', 'anfragen']) {
      await button(page, `Delete ${name}`).click();
      await page.getByRole('button', { name: 'Delete category' }).click();
      await expect(button(page, `Rename ${name}`)).toHaveCount(0);
    }
    await expect(page.getByText('No categories yet.')).toBeVisible();
    await expect(button(page, 'Add category')).toBeFocused();
  });

  test('moves the focus when a delete answers after the dialog closed', async ({
    page,
  }) => {
    const mailbox = await openCategories(page);
    const release = mailbox.holdNextCategorySave();

    await button(page, 'Delete Invoices').click();
    await button(page, 'Delete category').click();
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    release();

    await expect(button(page, 'Rename Invoices')).toHaveCount(0);
    await expect(button(page, 'Rename Newsletters')).toBeFocused();
  });

  test('offers a retry when loading fails', async ({ page }) => {
    const mailbox = await stubMailbox(page, { categories });
    const recover = mailbox.failCategoryLoads();
    await openMailSettings(page, '/settings/mail/categories');
    const message = page
      .getByRole('alert')
      .filter({ hasText: "The categories couldn't be loaded." });
    await expect(message).toBeVisible();
    await expect(button(page, 'Add category')).toBeDisabled();
    await expect(page.getByText('No categories yet.')).toHaveCount(0);

    recover();
    await button(page, 'Try again').click();

    await expect(button(page, 'Rename Invoices')).toBeVisible();
    await expect(message).toHaveCount(0);
    await expect(button(page, 'Add category')).toBeEnabled();
  });

  test('keeps the new box while its request runs', async ({ page }) => {
    const mailbox = await openCategories(page);
    const release = mailbox.holdNextCategorySave();
    const name = page.getByRole('textbox', { name: 'Category name' });

    await button(page, 'Add category').click();
    await name.fill('Bills');
    await name.press('Enter');
    await expect(button(page, 'Cancel')).toBeDisabled();
    await name.press('Escape');
    await expect(name).toHaveValue('Bills');

    release();

    await expect(button(page, 'Rename Bills')).toBeVisible();
    await expect(name).toHaveCount(0);
    expect(mailbox.categoryRequests).toHaveLength(1);
  });

  test('can be cancelled again after a failed request', async ({ page }) => {
    const mailbox = await openCategories(page);
    mailbox.failNextCategorySave();
    const name = page.getByRole('textbox', { name: 'Category name' });

    await button(page, 'Add category').click();
    await name.fill('Bills');
    // The footer button, the header one is disabled meanwhile.
    await page.getByRole('button', { name: 'Add category' }).last().click();
    await expect(page.getByText('Failed to create category')).toBeVisible();
    await expect(name).toHaveValue('Bills');
    await name.press('Escape');

    await expect(name).toHaveCount(0);
  });
});
