import { expect } from '@playwright/test';
import type { APIRequestContext, Page } from '@playwright/test';
import { test } from './fixtures';
import { readWorkspaceId } from './worker-accounts';
import { seedTriggerAndAgentWorkflow } from './workflow-helpers';

const API_URL = 'http://localhost:3110';

function uniqueName(prefix: string): string {
  return `${prefix} ${crypto.randomUUID().slice(0, 8)}`;
}

async function seedWorkflow(request: APIRequestContext, name: string) {
  const response = await request.post(
    `${API_URL}/workspace/${readWorkspaceId()}/workflow`,
    {
      data: {
        name,
        definition: {
          nodes: [
            {
              id: 'trigger-1',
              type: 'trigger',
              position: { x: 0, y: 0 },
              data: { label: 'Start', config: { kind: 'manual' } },
            },
          ],
          edges: [],
        },
      },
    },
  );
  expect(response.ok()).toBe(true);
}

async function seedBranchingWorkflow(request: APIRequestContext, name: string) {
  const response = await request.post(
    `${API_URL}/workspace/${readWorkspaceId()}/workflow`,
    {
      data: {
        name,
        definition: {
          nodes: [
            {
              id: 'trigger-1',
              type: 'trigger',
              position: { x: 0, y: 0 },
              data: { label: 'Start', config: { kind: 'manual' } },
            },
            {
              id: 'condition-1',
              type: 'condition',
              position: { x: 0, y: 100 },
              data: {
                label: 'Check terms',
                config: {
                  left: '{{input}}',
                  operator: 'contains',
                  right: 'Invoice',
                },
              },
            },
            {
              id: 'transform-1',
              type: 'transform',
              position: { x: 0, y: 200 },
              data: { label: 'Tidy up', config: { template: '{{input}}' } },
            },
          ],
          edges: [
            { id: 'edge-1', source: 'trigger-1', target: 'condition-1' },
            {
              id: 'edge-2',
              source: 'condition-1',
              target: 'transform-1',
              sourceHandle: 'true',
            },
          ],
        },
      },
    },
  );
  expect(response.ok(), await response.text()).toBe(true);
}

async function openRowMenu(page: Page, rowText: string) {
  const row = page.getByRole('row').filter({ hasText: rowText });
  await row.getByRole('button', { name: 'Actions' }).click();
}

async function openPreview(page: Page, rowText: string) {
  const row = page.getByRole('row').filter({ hasText: rowText });
  await row.getByRole('button', { name: 'Preview' }).click();
}

async function publish(request: APIRequestContext, workflowId: string) {
  const response = await request.post(
    `${API_URL}/workspace/${readWorkspaceId()}/workflow/${workflowId}/publish`,
  );
  expect(response.ok(), await response.text()).toBe(true);
}

test('shows what starts a workflow and when it runs next', async ({
  page,
  request,
}) => {
  const draftName = uniqueName('Draft workflow');
  await seedWorkflow(request, draftName);
  const scheduledName = uniqueName('Scheduled workflow');
  const scheduledId = await seedTriggerAndAgentWorkflow(
    request,
    scheduledName,
    { kind: 'schedule', cron: '0 9 * * 1', timezone: 'Europe/Berlin' },
  );
  await publish(request, scheduledId);
  await page.goto('/workflow');

  const headers = page.getByRole('columnheader');
  await expect(headers).toContainText([
    'Workflow',
    'Status',
    'Schedule',
    'Next run',
    'Agents',
  ]);
  const draft = page.getByRole('row').filter({ hasText: draftName });
  await expect(draft).toContainText('Draft');
  await expect(draft).toContainText('Not scheduled');
  const scheduled = page.getByRole('row').filter({ hasText: scheduledName });
  await expect(scheduled).toContainText('Active');
  await expect(scheduled).toContainText('Every Monday at 09:00');
  await expect(draft).not.toContainText('When you click Run');
  await expect(scheduled).not.toContainText('Not scheduled');
});

test('opens the editor from a row', async ({ page, request }) => {
  const name = uniqueName('Row workflow');
  await seedWorkflow(request, name);
  await page.goto('/workflow');

  await page.getByRole('row').filter({ hasText: name }).click();

  await expect(page).toHaveURL(/\/workflow\/[^/?]+$/);
});

test('toggles the detail panel from the Preview button and opens the editor from there', async ({
  page,
  request,
}) => {
  const name = uniqueName('Listed workflow');
  await seedWorkflow(request, name);
  await page.goto('/workflow');
  const row = page.getByRole('row').filter({ hasText: name });
  const preview = row.getByRole('button', { name: 'Preview' });

  await preview.click();
  const panel = page.getByRole('dialog');
  await expect(panel).toContainText(name);
  await expect(row).toHaveAttribute('aria-selected', 'true');
  await expect(preview).toHaveAttribute('aria-expanded', 'true');

  await preview.click();
  await expect(panel).toBeHidden();
  await expect(preview).toHaveAttribute('aria-expanded', 'false');

  await preview.click();
  await panel.getByRole('link', { name: 'Open editor' }).click();

  await expect(page).toHaveURL(/\/workflow\/[^/?]+$/);
});

test('opens the runs panel from the detail panel', async ({
  page,
  request,
}) => {
  const name = uniqueName('Runs listed workflow');
  const workflowId = await seedTriggerAndAgentWorkflow(request, name);
  await publish(request, workflowId);
  const run = await request.post(
    `${API_URL}/workspace/${readWorkspaceId()}/workflow/${workflowId}/run`,
    { data: { input: 'Hello' } },
  );
  expect(run.ok()).toBe(true);
  await page.goto('/workflow');

  await openPreview(page, name);
  await page
    .getByRole('dialog')
    .getByRole('link', { name: /All runs/ })
    .click();

  await expect(page).toHaveURL(/\/workflow\/[^/?]+$/);
  await expect(page.getByRole('dialog')).toContainText('Runs');
});

test('deletes a workflow after confirming', async ({ page, request }) => {
  const name = uniqueName('Doomed workflow');
  await seedWorkflow(request, name);
  await page.goto('/workflow');
  await expect(page.getByRole('row').filter({ hasText: name })).toBeVisible();

  await openRowMenu(page, name);
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toContainText(`Delete “${name}”?`);
  await dialog.getByRole('button', { name: 'Delete workflow' }).click();

  await expect(page.getByRole('row').filter({ hasText: name })).toHaveCount(0);
});

test('creates a workflow in a dialog and picks its trigger', async ({
  page,
}) => {
  const name = uniqueName('Created workflow');
  await page.goto('/workflow');

  await page.getByRole('button', { name: 'New workflow' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'New workflow' });
  await dialog.getByLabel('Name').fill(name);
  await dialog.getByRole('button', { name: 'Create' }).click();

  await expect(page).toHaveURL(/\/workflow\/[^/?]+\?new=1$/);
  await expect(page.getByText('How should this workflow start?')).toBeVisible();
  await page.getByRole('option', { name: /On a schedule/ }).click();

  await expect(page).toHaveURL(/\/workflow\/[^/?]+$/);
  await expect(page.getByRole('dialog')).toContainText('Trigger');
  await expect(page.getByRole('banner')).toContainText(name);
});

test('requires a name in the new workflow dialog', async ({ page }) => {
  await page.goto('/workflow');
  await page.getByRole('button', { name: 'New workflow' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'New workflow' });

  await dialog.getByRole('button', { name: 'Create' }).click();

  await expect(dialog.getByText('Name is required.')).toBeVisible();
});

test('opens the new workflow dialog from the old create URL', async ({
  page,
}) => {
  await page.goto('/workflow/create');

  await expect(
    page.getByRole('dialog', { name: 'New workflow' }),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/workflow$/);
});

test('summarises a decision with a Yes and a No line and no step numbers', async ({
  page,
  request,
}) => {
  const name = uniqueName('Branching workflow');
  await seedBranchingWorkflow(request, name);
  await page.goto('/workflow');

  await openPreview(page, name);
  const panel = page.getByRole('dialog');

  await expect(panel.getByText('Check terms')).toBeVisible();
  await expect(panel.getByText('Condition · contains “Invoice”')).toBeVisible();
  const branches = panel.getByTestId('quick-view-branch');
  await expect(branches).toHaveCount(2);
  await expect(branches.nth(0)).toContainText('Yes');
  await expect(branches.nth(0)).toContainText('Tidy up');
  await expect(branches.nth(1)).toContainText('No');
  await expect(branches.nth(1)).toContainText('Ends here');
  await expect(panel.getByTestId('quick-view-row')).toHaveCount(1);
});
