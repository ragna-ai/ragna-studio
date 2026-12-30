import { expect } from '@playwright/test';
import type { APIRequestContext, Page } from '@playwright/test';
import { test } from './fixtures';
import { readWorkspaceId } from './worker-accounts';
import {
  API_URL,
  createdWorkflowSchema,
  seedAgent,
  seedTriggerAndAgentWorkflow,
  uniqueName,
} from './workflow-helpers';

async function addAgentStepAtEnd(page: Page) {
  await page.getByRole('button', { name: 'Add step at the end' }).click();
  await page.getByRole('option', { name: /Ask an agent/ }).click();
}

test('shows the name and Draft in the top bar', async ({ page, request }) => {
  const name = uniqueName('Editor workflow');
  const workflowId = await seedTriggerAndAgentWorkflow(request, name);

  await page.goto(`/workflow/${workflowId}`);

  await expect(page.getByRole('banner')).toContainText(name);
  await expect(page.getByText('Draft', { exact: true })).toBeVisible();
});

test('adds a step from the plus and removes it again', async ({
  page,
  request,
}) => {
  const workflowId = await seedTriggerAndAgentWorkflow(
    request,
    uniqueName('Stepped workflow'),
  );
  await page.goto(`/workflow/${workflowId}`);

  await addAgentStepAtEnd(page);

  const panel = page.getByRole('dialog');
  await expect(panel).toContainText('Step 2 · Agent');

  await panel.getByRole('button', { name: 'Remove step' }).click();

  await expect(panel).toBeHidden();
});

test('adds a second step while a step panel is open', async ({
  page,
  request,
}) => {
  const workflowId = await seedTriggerAndAgentWorkflow(
    request,
    uniqueName('Open panel workflow'),
  );
  await page.goto(`/workflow/${workflowId}`);
  await addAgentStepAtEnd(page);
  const panel = page.getByRole('dialog');
  await expect(panel).toContainText('Step 2 · Agent');

  await addAgentStepAtEnd(page);

  await expect(panel).toContainText('Step 3 · Agent');
});

test('saves an edit on its own and keeps it after a reload', async ({
  page,
  request,
}) => {
  const workflowId = await seedTriggerAndAgentWorkflow(
    request,
    uniqueName('Autosave workflow'),
  );
  await page.goto(`/workflow/${workflowId}`);
  await page.getByText('First agent', { exact: true }).click();
  const panel = page.getByRole('dialog');

  await panel.getByRole('textbox', { name: 'Step name' }).fill('Renamed agent');
  await panel.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByText('Saving…')).toBeHidden();
  await page.reload();

  await expect(page.getByText('Renamed agent', { exact: true })).toBeVisible();
});

test('does not save a step without an agent and says why', async ({
  page,
  request,
}) => {
  const workflowId = await seedTriggerAndAgentWorkflow(
    request,
    uniqueName('Invalid draft workflow'),
  );
  await page.goto(`/workflow/${workflowId}`);
  await addAgentStepAtEnd(page);
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();

  const notSaved = page.getByRole('button', {
    name: 'Not saved: 1 step needs attention',
  });
  await expect(notSaved).toBeVisible();
  await notSaved.click();

  await expect(page.getByRole('dialog')).toContainText('Step 2 · Agent');
});

test('blocks publishing with a step that needs attention', async ({
  page,
  request,
}) => {
  const workflowId = await seedTriggerAndAgentWorkflow(
    request,
    uniqueName('Blocked publish workflow'),
  );
  await page.goto(`/workflow/${workflowId}`);
  await addAgentStepAtEnd(page);
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();

  await page.getByRole('button', { name: 'Publish', exact: true }).click();

  await expect(
    page.getByText("Can't publish: 1 step needs attention"),
  ).toBeVisible();
  await expect(page.getByRole('dialog')).toContainText('Step 2 · Agent');
  await expect(page.getByText('Pick an agent.')).toBeVisible();
});

test('offers to publish and run when the draft has unpublished changes', async ({
  page,
  request,
}) => {
  const workflowId = await seedTriggerAndAgentWorkflow(
    request,
    uniqueName('Run dialog workflow'),
  );
  await page.goto(`/workflow/${workflowId}`);

  await page.getByRole('button', { name: 'Run', exact: true }).click();

  const dialog = page.getByRole('dialog', { name: 'Run workflow' });
  await expect(dialog).toContainText('Unpublished changes');
  await expect(
    dialog.getByRole('button', { name: 'Publish and run' }),
  ).toBeVisible();
});

async function saveSettings(
  page: Page,
  fields: { name?: string; description?: string },
) {
  await page.getByRole('button', { name: 'Workflow settings' }).click();
  const panel = page.getByRole('dialog');
  if (fields.name !== undefined) {
    await panel.getByLabel('Name').fill(fields.name);
  }
  if (fields.description !== undefined) {
    await panel.getByLabel('Description').fill(fields.description);
  }
  await expect(panel.getByText('Saved', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
}

test('saves a rename while a step still needs attention', async ({
  page,
  request,
}) => {
  const workflowId = await seedTriggerAndAgentWorkflow(
    request,
    uniqueName('Rename workflow'),
  );
  const newName = uniqueName('Renamed workflow');
  await page.goto(`/workflow/${workflowId}`);
  await addAgentStepAtEnd(page);
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();

  await saveSettings(page, { name: newName });
  await page.reload();

  await expect(page.getByRole('banner')).toContainText(newName);
});

test('saves a pending settings edit when the panel is closed', async ({
  page,
  request,
}) => {
  const workflowId = await seedTriggerAndAgentWorkflow(
    request,
    uniqueName('Flushed workflow'),
  );
  const newName = uniqueName('Flushed rename');
  await page.goto(`/workflow/${workflowId}`);
  await page.getByRole('button', { name: 'Workflow settings' }).click();
  const panel = page.getByRole('dialog');
  await panel.getByLabel('Name').fill(newName);

  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await page.reload();

  await expect(page.getByRole('banner')).toContainText(newName);
});

test('autosaves the settings after typing stops', async ({ page, request }) => {
  const workflowId = await seedTriggerAndAgentWorkflow(
    request,
    uniqueName('Autosave workflow'),
  );
  const newName = uniqueName('Autosaved rename');
  await page.goto(`/workflow/${workflowId}`);
  await page.getByRole('button', { name: 'Workflow settings' }).click();
  const panel = page.getByRole('dialog');
  await panel.getByLabel('Name').fill(newName);

  await expect(panel.getByText('Saved', { exact: true })).toBeVisible();
  await expect(page.locator('header')).toContainText(newName);
  await page.reload();
  await expect(page.getByRole('banner')).toContainText(newName);
});

test('shows an error for an empty name and restores the saved name on close', async ({
  page,
  request,
}) => {
  const name = uniqueName('Named workflow');
  const workflowId = await seedTriggerAndAgentWorkflow(request, name);
  await page.goto(`/workflow/${workflowId}`);
  await page.getByRole('button', { name: 'Workflow settings' }).click();
  const panel = page.getByRole('dialog');
  await panel.getByLabel('Name').fill('');

  await expect(panel.getByText('Name is required.')).toBeVisible();
  await expect(page.getByText('Not saved', { exact: true })).toHaveCount(2);
  await expect(page.locator('header')).toContainText(name);

  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(page.getByText('Not saved', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Workflow settings' }).click();
  await expect(page.getByRole('dialog').getByLabel('Name')).toHaveValue(name);
  await expect(page.getByText('Name is required.')).toHaveCount(0);

  await page.reload();
  await expect(page.getByRole('banner')).toContainText(name);
});

test('clears the description and keeps it cleared after a reload', async ({
  page,
  request,
}) => {
  const workflowId = await seedTriggerAndAgentWorkflow(
    request,
    uniqueName('Describe workflow'),
  );
  await page.goto(`/workflow/${workflowId}`);
  await saveSettings(page, { description: 'Some text' });
  await saveSettings(page, { description: '' });
  await page.reload();
  await page.getByRole('button', { name: 'Workflow settings' }).click();

  await expect(page.getByRole('dialog').getByLabel('Description')).toHaveValue(
    '',
  );
});

test('does not focus a field when a step panel opens', async ({
  page,
  request,
}) => {
  const workflowId = await seedTriggerAndAgentWorkflow(
    request,
    uniqueName('Focus workflow'),
  );
  await page.goto(`/workflow/${workflowId}`);

  await page.getByText('First agent', { exact: true }).click();

  const panel = page.getByRole('dialog');
  await expect(panel).toContainText('Step 1 · Agent');
  await expect(
    panel.getByRole('textbox', { name: 'Step name' }),
  ).not.toBeFocused();
});

test('closes the runs panel when the overlay is clicked', async ({
  page,
  request,
}) => {
  const workflowId = await seedTriggerAndAgentWorkflow(
    request,
    uniqueName('Outside click workflow'),
  );
  await page.goto(`/workflow/${workflowId}`);
  await page.getByRole('button', { name: 'Runs' }).click();
  const panel = page.getByRole('dialog');
  await expect(panel.getByText('No runs yet.')).toBeVisible();

  await clickOverlay(page);

  await expect(panel).toBeHidden();
});

async function openWorkflow(
  page: Page,
  request: APIRequestContext,
  prefix: string,
) {
  const workflowId = await seedTriggerAndAgentWorkflow(
    request,
    uniqueName(prefix),
  );
  await page.goto(`/workflow/${workflowId}`);
}

async function clickOverlay(page: Page) {
  await page
    .locator('[data-slot="sheet-overlay"]')
    .click({ position: { x: 20, y: 300 } });
}

async function clickEmptyCanvas(page: Page) {
  await page.locator('.vue-flow__pane').click({ position: { x: 20, y: 300 } });
}

test('closes the settings panel when the overlay is clicked', async ({
  page,
  request,
}) => {
  await openWorkflow(page, request, 'Settings outside workflow');
  await page.getByRole('button', { name: 'Workflow settings' }).click();
  const panel = page.getByRole('dialog');
  await expect(panel).toBeVisible();

  await clickOverlay(page);

  await expect(panel).toBeHidden();
});

test('closes the step panel when the empty canvas is clicked', async ({
  page,
  request,
}) => {
  await openWorkflow(page, request, 'Step outside workflow');
  await page.getByText('First agent', { exact: true }).click();
  const panel = page.getByRole('dialog');
  await expect(panel).toBeVisible();

  await clickEmptyCanvas(page);

  await expect(panel).toBeHidden();
});

test('keeps the step panel open while an agent is picked in a list', async ({
  page,
  request,
}) => {
  await openWorkflow(page, request, 'Select workflow');
  await page.getByText('First agent', { exact: true }).click();
  const panel = page.getByRole('dialog');

  await panel.getByRole('combobox').first().click();
  await page.getByRole('option').first().click();

  await expect(panel).toContainText('Step 1 · Agent');
});

test('counts the steps and conditions in the canvas chip', async ({
  page,
  request,
}) => {
  const workflowId = await seedTriggerAndAgentWorkflow(
    request,
    uniqueName('Counted workflow'),
  );
  await page.goto(`/workflow/${workflowId}`);
  await expect(page.getByText('1 step', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Add step at the end' }).click();
  await page.getByRole('option', { name: /Check a condition/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();

  await expect(
    page.getByText('2 steps · 1 condition', { exact: true }),
  ).toBeVisible();
});

test('configures a condition in words', async ({ page, request }) => {
  const workflowId = await seedTriggerAndAgentWorkflow(
    request,
    uniqueName('Condition workflow'),
  );
  await page.goto(`/workflow/${workflowId}`);
  await page.getByRole('button', { name: 'Add step at the end' }).click();
  await page.getByRole('option', { name: /Check a condition/ }).click();
  const panel = page.getByRole('dialog');
  await expect(panel).toContainText('Output of: First agent');

  await panel.getByRole('combobox', { name: 'Condition' }).click();
  await page.getByRole('option', { name: 'contains' }).click();

  await expect(panel.getByLabel('Value')).toBeVisible();
  await expect(panel.getByTestId('condition-then-yes')).toHaveText(
    'the run ends',
  );
  await expect(panel.getByTestId('condition-then-no')).toHaveText(
    'the run ends',
  );
});

async function seedBranchingWorkflow(
  request: APIRequestContext,
  name: string,
): Promise<string> {
  const agentId = await seedAgent(request);
  const agentNode = (id: string, label: string, y: number) => ({
    id,
    type: 'agent',
    position: { x: 0, y },
    data: { label, config: { agentId, prompt: '{{input}}' } },
  });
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
                label: 'Check it',
                config: { left: '{{input}}', operator: 'isNotEmpty' },
              },
            },
            agentNode('agent-yes', 'Yes step', 200),
            agentNode('agent-no', 'No step', 200),
          ],
          edges: [
            { id: 'e1', source: 'trigger-1', target: 'condition-1' },
            {
              id: 'e2',
              source: 'condition-1',
              target: 'agent-yes',
              sourceHandle: 'true',
            },
            {
              id: 'e3',
              source: 'condition-1',
              target: 'agent-no',
              sourceHandle: 'false',
            },
          ],
        },
      },
    },
  );
  expect(response.ok(), await response.text()).toBe(true);
  return createdWorkflowSchema.parse(await response.json()).workflow.id;
}

test('confirms removing a condition above its open panel', async ({
  page,
  request,
}) => {
  const workflowId = await seedBranchingWorkflow(
    request,
    uniqueName('Branching workflow'),
  );
  await page.goto(`/workflow/${workflowId}`);
  await page.locator('.vue-flow__node', { hasText: 'Check it' }).click();
  const panel = page.getByRole('dialog');
  await expect(panel).toContainText('Then');
  await expect(panel.getByTestId('condition-then-yes')).toHaveText(
    'continue with Yes step',
  );
  await expect(panel.getByTestId('condition-then-no')).toHaveText(
    'continue with No step',
  );

  await panel.getByRole('button', { name: 'Remove step' }).click();
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Remove', exact: true })
    .click();

  await expect(
    page.locator('.vue-flow__node', { hasText: 'No step' }),
  ).toHaveCount(0);
  await expect(
    page.locator('.vue-flow__node', { hasText: 'Yes step' }),
  ).toBeVisible();
});

test('keeps the text of a transform with its input chip after a reload', async ({
  page,
  request,
}) => {
  const workflowId = await seedTriggerAndAgentWorkflow(
    request,
    uniqueName('Transform workflow'),
  );
  await page.goto(`/workflow/${workflowId}`);
  await page.getByRole('button', { name: 'Add step at the end' }).click();
  await page.getByRole('option', { name: /Combine results/ }).click();
  const panel = page.getByRole('dialog');
  const field = panel.getByRole('textbox', { name: 'Text' });
  await field.click();
  await page.keyboard.type('Summary: ');

  await panel.getByRole('button', { name: 'Insert input' }).click();

  await expect(panel.locator('[data-template-input]')).toHaveCount(2);
  await expect(panel.locator('[data-template-input]').first()).toHaveText(
    'Output of: First agent',
  );
  await expect(page.getByText('Saving…')).toBeHidden();
  await page.reload();
  await page.locator('.vue-flow__node', { hasText: 'Combine results' }).click();
  const reopened = page.getByRole('dialog');
  await expect(reopened.locator('[data-template-input]')).toHaveCount(2);
  await expect(reopened.getByRole('textbox', { name: 'Text' })).toContainText(
    'Summary:',
  );
});

test('deletes the workflow from its settings and returns to the list', async ({
  page,
  request,
}) => {
  const name = uniqueName('Settings doomed workflow');
  const workflowId = await seedTriggerAndAgentWorkflow(request, name);
  await page.goto(`/workflow/${workflowId}`);
  await page.getByRole('button', { name: 'Workflow settings' }).click();
  const panel = page.getByRole('dialog');
  await expect(panel).toContainText('Shown under the name in the list.');
  await expect(panel).toContainText(/Created .* · changed /);

  await panel.getByRole('button', { name: 'Delete workflow' }).click();
  const confirm = page.getByRole('alertdialog');
  await expect(confirm).toContainText(`Delete “${name}”?`);
  await expect(confirm).toContainText("This can't be undone.");
  await confirm.getByRole('button', { name: 'Delete workflow' }).click();

  await expect(page).toHaveURL(/\/workflow$/);
  await expect(page.getByText('Workflow deleted')).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: name })).toHaveCount(0);
});

test('opens the runs panel from the runs query and drops it', async ({
  page,
  request,
}) => {
  const workflowId = await seedTriggerAndAgentWorkflow(
    request,
    uniqueName('Runs link workflow'),
  );
  await page.goto(`/workflow/${workflowId}?runs=1`);

  await expect(page.getByRole('dialog')).toContainText('Runs');
  await expect(page).toHaveURL(/\/workflow\/[^/?]+$/);
});

test('Enter right after Escape leaves the closed panel alone', async ({
  page,
  request,
}) => {
  const workflowId = await seedTriggerAndAgentWorkflow(
    request,
    uniqueName('Escape then Enter workflow'),
  );
  const newName = uniqueName('Escape then Enter rename');
  await page.goto(`/workflow/${workflowId}`);
  await page.getByRole('button', { name: 'Workflow settings' }).click();
  const panel = page.getByRole('dialog');
  await panel.getByLabel('Name').fill(newName);

  await page.keyboard.press('Escape');
  await page.keyboard.press('Enter');
  await expect(panel).toBeHidden();
  await expect(
    page.getByRole('button', { name: 'Workflow settings' }),
  ).toBeFocused();

  await page.reload();
  await expect(page.getByRole('banner')).toContainText(newName);
});
