import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { test } from '../fixtures';
import { readWorkspaceId } from '../worker-accounts';
import {
  API_URL,
  seedTriggerAndAgentWorkflow,
  uniqueName,
} from '../workflow-helpers';
import { AUTOSAVE_DELAY_MS, trackSaves } from './helpers';

function workflowSavePattern(workflowId: string): string {
  return `${API_URL}/workspace/${readWorkspaceId()}/workflow/${workflowId}`;
}

async function addUnfinishedAgentStep(page: Page) {
  await page.getByRole('button', { name: 'Add step at the end' }).click();
  await page.getByRole('option', { name: /Ask an agent/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  await expect(
    page.getByRole('button', { name: 'Not saved: 1 step needs attention' }),
  ).toBeVisible();
}

async function tryLeaveToWorkflowList(page: Page) {
  await page.getByRole('link', { name: 'Workflows' }).first().click();
}

test('saves an edited step after the pause', async ({ page, request }) => {
  const workflowId = await seedTriggerAndAgentWorkflow(
    request,
    uniqueName('Steps autosave'),
  );
  const saves = trackSaves(page, workflowSavePattern(workflowId));
  await page.clock.install();
  await page.goto(`/workflow/${workflowId}`);

  await page.getByText('First agent', { exact: true }).click();
  await page
    .getByRole('dialog')
    .getByRole('textbox', { name: 'Step name' })
    .fill('Renamed by autosave');
  expect(saves).toHaveLength(0);
  await page.clock.fastForward(AUTOSAVE_DELAY_MS);
  await expect.poll(() => saves.length).toBe(1);

  await page.reload();
  await expect(
    page.getByText('Renamed by autosave', { exact: true }),
  ).toBeVisible();
});

test('saves the settings after the pause', async ({ page, request }) => {
  const workflowId = await seedTriggerAndAgentWorkflow(
    request,
    uniqueName('Settings autosave'),
  );
  const newName = uniqueName('Autosaved name');
  const saves = trackSaves(page, workflowSavePattern(workflowId));
  await page.clock.install();
  await page.goto(`/workflow/${workflowId}`);

  await page.getByRole('button', { name: 'Workflow settings' }).click();
  await page.getByRole('dialog').getByLabel('Name').fill(newName);
  await page.clock.fastForward(AUTOSAVE_DELAY_MS);
  await expect.poll(() => saves.length).toBe(1);

  await page.reload();
  await expect(page.getByRole('banner')).toContainText(newName);
});

test('asks before leaving with a step that cannot be saved, and staying keeps it', async ({
  page,
  request,
}) => {
  const workflowId = await seedTriggerAndAgentWorkflow(
    request,
    uniqueName('Blocked stay'),
  );
  await page.goto(`/workflow/${workflowId}`);
  await addUnfinishedAgentStep(page);

  await tryLeaveToWorkflowList(page);
  await expect(page.getByText('Leave without saving?')).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();

  await expect(page).toHaveURL(new RegExp(`/workflow/${workflowId}$`));
  await expect(
    page.getByRole('button', { name: 'Not saved: 1 step needs attention' }),
  ).toBeVisible();
});

test('leaves without sending a save when the user confirms leaving a blocked draft', async ({
  page,
  request,
}) => {
  const workflowId = await seedTriggerAndAgentWorkflow(
    request,
    uniqueName('Blocked leave'),
  );
  const saves = trackSaves(page, workflowSavePattern(workflowId));
  await page.goto(`/workflow/${workflowId}`);
  await addUnfinishedAgentStep(page);

  await tryLeaveToWorkflowList(page);
  await page.getByRole('button', { name: 'Leave', exact: true }).click();

  await expect(page).toHaveURL(/\/workflow$/);
  expect(saves).toHaveLength(0);
});
