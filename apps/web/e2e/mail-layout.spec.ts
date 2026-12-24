import { expect, type Page } from '@playwright/test';
import { stubMailbox } from './autosave/email-stub';
import { test } from './fixtures';

const WIDE = { width: 1440, height: 900 };
const NARROW = { width: 1280, height: 800 };

test.use({ viewport: WIDE });

function mailNav(page: Page) {
  return page.getByRole('navigation', { name: 'Mail navigation' });
}

function foldButton(page: Page) {
  return page.getByRole('button', { name: 'Collapse mail navigation' });
}

function expandButton(page: Page) {
  return page.getByRole('button', { name: 'Expand mail navigation' });
}

function appSidebarToggle(page: Page) {
  return page.getByRole('button', { name: 'Collapse sidebar' });
}

function searchField(page: Page) {
  return page.getByRole('textbox', { name: 'Search mail' });
}

/** The words "Drafts" only show in the open nav; the rail has icons only. */
function draftsText(page: Page) {
  return mailNav(page).getByText('Drafts', { exact: true });
}

async function openMail(page: Page, path = '/mail') {
  await page.goto(path);
  // Mail only opens in the private workspace, the worker starts in a shared one.
  await page
    .getByRole('button', { name: 'Switch to your private workspace' })
    .click();
}

test.describe('mail layout', () => {
  test('opens the nav at 1440 x 900', async ({ page }) => {
    await stubMailbox(page);
    await openMail(page);

    await expect(draftsText(page)).toBeVisible();
    await expect(foldButton(page)).toBeVisible();
  });

  test('remembers a folded nav after a reload', async ({ page }) => {
    await stubMailbox(page);
    await openMail(page);

    await foldButton(page).click();
    await expect(draftsText(page)).toBeHidden();
    await page.reload();

    await expect(expandButton(page)).toBeVisible();
    await expect(draftsText(page)).toBeHidden();
    await expandButton(page).click();
    await expect(draftsText(page)).toBeVisible();
  });

  test('folds on a narrow window without changing the choice', async ({
    page,
  }) => {
    await stubMailbox(page);
    await openMail(page);
    await expect(draftsText(page)).toBeVisible();

    await page.setViewportSize(NARROW);
    await expect(draftsText(page)).toBeHidden();
    await expect(expandButton(page)).toHaveCount(0);

    await page.setViewportSize(WIDE);
    await expect(draftsText(page)).toBeVisible();
  });

  test('keeps the app sidebar toggle in every nav state', async ({ page }) => {
    await stubMailbox(page);
    await openMail(page);
    await expect(foldButton(page)).toBeVisible();
    await expect(appSidebarToggle(page)).toBeVisible();
    await expect(expandButton(page)).toHaveCount(0);

    await foldButton(page).click();
    await expect(expandButton(page)).toBeVisible();
    await expect(appSidebarToggle(page)).toBeVisible();

    await page.setViewportSize(NARROW);
    await expect(expandButton(page)).toHaveCount(0);
    await expect(appSidebarToggle(page)).toBeVisible();
  });

  test('moves focus between the fold and expand buttons', async ({ page }) => {
    await stubMailbox(page);
    await openMail(page);

    await foldButton(page).press('Enter');
    await expect(expandButton(page)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(foldButton(page)).toBeFocused();
  });

  test('keeps the search focused when typing leaves Drafts', async ({
    page,
  }) => {
    await stubMailbox(page);
    await openMail(page, '/mail?folder=drafts');
    await expect(page.getByText('Re: Alpha')).toBeVisible();

    await searchField(page).pressSequentially('inv');
    await expect(page.getByText('No results for your search.')).toBeVisible();
    await page.keyboard.type('oice');

    await expect(searchField(page)).toBeFocused();
    await expect(searchField(page)).toHaveValue('invoice');
  });

  test('empties the search when a folder is clicked', async ({ page }) => {
    await stubMailbox(page);
    await openMail(page);
    await searchField(page).fill('invoice');
    await expect(page.getByText('No results for your search.')).toBeVisible();

    await mailNav(page).getByRole('button', { name: 'Inbox' }).click();

    await expect(searchField(page)).toHaveValue('');
    await expect(
      page.getByRole('listitem').filter({ hasText: 'Thread Alpha' }),
    ).toBeVisible();
  });

  test('marks Drafts on the rail when agent drafts wait', async ({ page }) => {
    await stubMailbox(page, { draftOrigin: 'ai' });
    await openMail(page);

    await foldButton(page).click();

    await expect(
      mailNav(page).getByRole('button', {
        name: 'Drafts, agent drafts waiting',
      }),
    ).toBeVisible();
  });

  test('leaves the rail unmarked for your own drafts', async ({ page }) => {
    await stubMailbox(page);
    await openMail(page);

    await foldButton(page).click();

    await expect(
      mailNav(page).getByRole('button', { name: 'Drafts', exact: true }),
    ).toBeVisible();
  });
});
