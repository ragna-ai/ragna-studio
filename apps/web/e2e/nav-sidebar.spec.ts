import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { ALPHA, stubMailbox } from './autosave/email-stub';
import { seedTask, typeInEditor, uniqueText } from './autosave/helpers';
import { test } from './fixtures';

const REMOVED_SHOW_LABELS_KEY = 'nav-sidebar:show-labels-when-collapsed';
const EXPANDED_KEY = 'nav-sidebar:expanded';

function sidebar(page: Page) {
  return page.getByRole('complementary');
}

const NEW_WORKSPACE_NAME = 'E2E Second Space';

function userRow(page: Page) {
  return sidebar(page).getByRole('button').last();
}

async function openUserMenu(page: Page) {
  await userRow(page).click();
}

function workspaceRow(page: Page) {
  return page.getByRole('button', { name: /, switch workspace$/ });
}

function collapseToggle(page: Page) {
  return page.getByRole('button', { name: 'Collapse sidebar' });
}

function expandEntry(page: Page) {
  return page.getByRole('menuitem', { name: 'Expand sidebar' });
}

function agentsLabel(page: Page) {
  return sidebar(page).getByText('Agents', { exact: true });
}

async function collapseSidebar(page: Page) {
  await collapseToggle(page).click();
  await expect(agentsLabel(page)).toBeHidden();
}

async function expandSidebar(page: Page) {
  await workspaceRow(page).click();
  await expandEntry(page).click();
  await expect(agentsLabel(page)).toBeVisible();
}

async function startCollapsed(page: Page) {
  await page.addInitScript(
    (key) => localStorage.setItem(key, 'false'),
    EXPANDED_KEY,
  );
}

/** Away from the app sidebar and its menu. */
async function leaveWithMouse(page: Page) {
  await page.mouse.move(900, 500);
}

test.describe('app sidebar', () => {
  test('is expanded for a user who never toggled it', async ({ page }) => {
    await page.goto('/');

    await expect(agentsLabel(page)).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Collapse sidebar' }),
    ).toBeVisible();
  });

  test('shows labels everywhere when expanded and icons only when collapsed', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(
      sidebar(page).getByText('Notifications', { exact: true }),
    ).toBeVisible();
    await expect(
      sidebar(page).getByRole('button', { name: 'Notifications' }),
    ).toContainText('Notifications');

    await collapseSidebar(page);
    await expect(
      sidebar(page).getByText('Notifications', { exact: true }),
    ).toBeHidden();

    await expandSidebar(page);
  });

  test('keeps the expanded state after a reload', async ({ page }) => {
    await page.goto('/');
    await collapseSidebar(page);
    await expandSidebar(page);
    await page.reload();

    await expect(
      page.getByRole('button', { name: 'Collapse sidebar' }),
    ).toBeVisible();
  });

  test('shows icons only for a user who had turned on show-labels', async ({
    page,
  }) => {
    await page.addInitScript(
      ([removedKey, expandedKey]) => {
        localStorage.setItem(removedKey, 'true');
        localStorage.setItem(expandedKey, 'false');
      },
      [REMOVED_SHOW_LABELS_KEY, EXPANDED_KEY],
    );
    await page.goto('/');

    await expect(
      sidebar(page).getByRole('link', { name: 'Agents' }),
    ).toBeVisible();
    await expect(agentsLabel(page)).toBeHidden();
    expect(
      await page.evaluate(
        (key) => localStorage.getItem(key),
        REMOVED_SHOW_LABELS_KEY,
      ),
    ).toBeNull();
  });

  test('groups the nav with labels when expanded and without when collapsed', async ({
    page,
  }) => {
    await page.goto('/');
    for (const groupLabel of ['Work', 'AI', 'Create']) {
      await expect(
        sidebar(page).getByText(groupLabel, { exact: true }),
      ).toBeVisible();
    }

    await collapseSidebar(page);
    for (const groupLabel of ['Work', 'AI', 'Create']) {
      await expect(
        sidebar(page).getByText(groupLabel, { exact: true }),
      ).toBeHidden();
    }
    await expect(
      sidebar(page).getByRole('link', { name: 'Tasks' }),
    ).toBeVisible();
  });

  test('keeps the user menu open when its trigger is clicked after hovering', async ({
    page,
  }) => {
    await page.goto('/');
    await openUserMenu(page);

    await expect(page.getByRole('menu')).toBeVisible();
  });

  test('shows the version and opens settings from the user menu', async ({
    page,
  }) => {
    await page.goto('/');
    await openUserMenu(page);
    await expect(page.getByText(/^Version /)).toBeVisible();

    await page.getByRole('menuitem', { name: 'Settings' }).click();
    await expect(page).toHaveURL(/\/settings\/profile$/);
  });

  test('switches workspace from the workspace row', async ({ page }) => {
    await page.goto('/');
    await workspaceRow(page).click();
    await page.getByRole('menuitem', { name: 'Add workspace' }).click();
    await page.getByRole('dialog').getByLabel('Name').fill(NEW_WORKSPACE_NAME);
    await page.getByRole('button', { name: 'Create workspace' }).click();

    await workspaceRow(page).click();
    await page.getByRole('menuitem', { name: NEW_WORKSPACE_NAME }).click();

    await expect(
      workspaceRow(page).getByText(NEW_WORKSPACE_NAME, { exact: true }),
    ).toBeVisible();
  });

  test('collapses with the toggle and expands from the workspace menu by mouse', async ({
    page,
  }) => {
    await page.goto('/');

    await collapseSidebar(page);
    await expect(workspaceRow(page)).toBeFocused();
    await expect(collapseToggle(page)).toHaveCount(0);

    await expandSidebar(page);
    await expect(collapseToggle(page)).toBeFocused();
    await expect(page.getByRole('menu')).toBeHidden();

    await workspaceRow(page).click();
    await expect(page.getByRole('menu')).toBeVisible();
    await expect(expandEntry(page)).toHaveCount(0);
  });

  test('collapses and expands with the keyboard alone', async ({ page }) => {
    await page.goto('/');

    await collapseToggle(page).press('Enter');
    await expect(workspaceRow(page)).toBeFocused();

    await page.keyboard.press('Enter');
    await expect(expandEntry(page)).toBeFocused();
    await page.keyboard.press('Enter');

    await expect(agentsLabel(page)).toBeVisible();
    await expect(collapseToggle(page)).toBeFocused();
  });

  test('has the collapse toggle only in the app sidebar', async ({ page }) => {
    const appSidebar = page.getByRole('complementary').filter({
      has: page.getByRole('navigation', { name: 'Main navigation' }),
    });
    await page.goto('/');
    await expect(collapseToggle(page)).toHaveCount(1);
    await expect(
      appSidebar.getByRole('button', { name: 'Collapse sidebar' }),
    ).toBeVisible();

    await page.goto('/chat');
    await page.getByRole('button', { name: 'History', exact: true }).click();
    await expect(
      page.getByRole('button', { name: 'Hide chat list' }),
    ).toBeVisible();
    await expect(collapseToggle(page)).toHaveCount(1);
  });
});

test.describe('workspace menu on hover', () => {
  test.beforeEach(async ({ page }) => {
    await startCollapsed(page);
  });

  test('opens without taking focus and closes after leaving', async ({
    page,
  }) => {
    await page.goto('/');

    await workspaceRow(page).hover();
    await expect(expandEntry(page)).toBeVisible();
    await expect(page.locator('body')).toBeFocused();

    await leaveWithMouse(page);
    await expect(page.getByRole('menu')).toBeHidden();
  });

  test('stays closed after collapsing until the pointer comes back', async ({
    page,
  }) => {
    await page.goto('/');
    await expandSidebar(page);
    await page.clock.install();
    await workspaceRow(page).hover({ position: { x: 20, y: 26 } });

    await collapseToggle(page).press('Enter');
    await expect(agentsLabel(page)).toBeHidden();
    await page.clock.runFor(1000);
    await expect(page.getByRole('menu')).toHaveCount(0);

    await leaveWithMouse(page);
    await workspaceRow(page).hover();
    await page.clock.runFor(1000);
    await expect(page.getByRole('menu')).toBeVisible();
  });

  test('stays open after a click once the mouse leaves', async ({ page }) => {
    await page.clock.install();
    await page.goto('/');
    await workspaceRow(page).hover();
    await expect(page.getByRole('menu')).toBeVisible();

    await workspaceRow(page).click();
    await expect(page.getByRole('menu')).toBeFocused();
    await leaveWithMouse(page);
    await page.clock.runFor(1000);

    await expect(page.getByRole('menu')).toBeVisible();
  });

  test('does not open when the pointer only passes over', async ({ page }) => {
    await page.clock.install();
    await page.goto('/');
    await expect(workspaceRow(page)).toBeVisible();
    await page.clock.pauseAt(Date.now() + 60_000);

    await workspaceRow(page).hover();
    await page.clock.runFor(100);
    await leaveWithMouse(page);
    await page.clock.runFor(1000);
    await expect(page.getByRole('menu')).toHaveCount(0);

    await workspaceRow(page).hover();
    await page.clock.runFor(1000);
    await expect(page.getByRole('menu')).toBeVisible();
  });

  test('gives the focus back to a mail draft', async ({ page }) => {
    await stubMailbox(page);
    await page.goto(`/mail/${ALPHA.threadId}`);
    // Mail only opens in the private workspace, the worker starts in a shared one.
    await page
      .getByRole('button', { name: 'Switch to your private workspace' })
      .click();
    const body = page.locator('[contenteditable="true"]');
    await expect(body).toContainText(ALPHA.body);
    await typeInEditor(page, 'before ');

    await workspaceRow(page).hover();
    const entry = page.getByRole('menuitem', { name: 'Add workspace' });
    await entry.hover();
    await expect(entry).toBeFocused();
    await leaveWithMouse(page);

    await expect(page.getByRole('menu')).toBeHidden();
    await expect(body).toBeFocused();
    await page.keyboard.type('after');
    await expect(body).toContainText('before ');
    await expect(body).toContainText('after');
  });

  test('keeps the text of a field that saves on blur', async ({
    page,
    request,
  }) => {
    const taskId = await seedTask(request, uniqueText('Hovered'));
    await page.goto(`/tasks/${taskId}`);
    const title = page.getByRole('textbox', { name: 'Rename task' });
    await title.fill('Kept');

    await workspaceRow(page).hover();
    const entry = page.getByRole('menuitem', { name: 'Add workspace' });
    await entry.hover();
    await leaveWithMouse(page);

    await expect(page.getByRole('menu')).toBeHidden();
    await expect(title).toBeFocused();
    await page.keyboard.type(' title');
    await expect(title).toHaveValue('Kept title');
  });
});
