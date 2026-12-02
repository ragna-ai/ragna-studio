import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from '@playwright/test';
import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { STORAGE_STATE_PATH } from '../playwright.config';

const API_URL = 'http://localhost:3110';

const storageStateSchema = z.object({
  origins: z.array(
    z.object({
      localStorage: z.array(z.object({ name: z.string(), value: z.string() })),
    }),
  ),
});

const modelsSchema = z.object({
  models: z.array(z.object({ id: z.string() })),
});

const createdAgentSchema = z.object({ agent: z.object({ id: z.string() }) });

const createdWorkflowSchema = z.object({
  workflow: z.object({ id: z.string() }),
});

function readWorkspaceId(): string {
  const state = storageStateSchema.parse(
    JSON.parse(readFileSync(STORAGE_STATE_PATH, 'utf8')),
  );
  const entry = state.origins
    .flatMap((origin) => origin.localStorage)
    .find((item) => item.name === 'workspace-scope');
  if (!entry) {
    throw new Error('workspace-scope missing in storage state');
  }
  return entry.value;
}

function uniqueName(prefix: string): string {
  return `${prefix} ${crypto.randomUUID().slice(0, 8)}`;
}

async function seedAgent(request: APIRequestContext): Promise<string> {
  const modelsResponse = await request.get(`${API_URL}/aimodel`);
  expect(modelsResponse.ok()).toBe(true);
  const [model] = modelsSchema.parse(await modelsResponse.json()).models;
  const response = await request.post(
    `${API_URL}/workspace/${readWorkspaceId()}/agent`,
    {
      data: {
        name: uniqueName('Editor agent'),
        aiModelId: model?.id,
        systemPrompt: '',
        toolGrants: [],
      },
    },
  );
  expect(response.ok()).toBe(true);
  return createdAgentSchema.parse(await response.json()).agent.id;
}

async function seedTriggerAndAgentWorkflow(
  request: APIRequestContext,
  name: string,
): Promise<string> {
  const agentId = await seedAgent(request);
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
              id: 'agent-1',
              type: 'agent',
              position: { x: 0, y: 200 },
              data: {
                label: 'First agent',
                config: { agentId, prompt: '{{input}}' },
              },
            },
          ],
          edges: [{ id: 'edge-1', source: 'trigger-1', target: 'agent-1' }],
        },
      },
    },
  );
  expect(response.ok(), await response.text()).toBe(true);
  const created = createdWorkflowSchema.parse(await response.json());
  return created.workflow.id;
}

async function addAgentStepAtEnd(page: Page) {
  await page.getByRole('button', { name: 'Add step at the end' }).click();
  await page.getByRole('option', { name: /Ask an agent/ }).click();
}

test('shows the name and Draft in the top bar', async ({ page, request }) => {
  const name = uniqueName('Editor workflow');
  const workflowId = await seedTriggerAndAgentWorkflow(request, name);

  await page.goto(`/workflow/${workflowId}`);

  await expect(page.getByRole('banner')).toContainText(name);
  await expect(page.getByRole('banner')).toContainText('Draft');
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
  await panel.getByRole('button', { name: 'Save' }).click();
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

test('discards the settings when the panel is closed without saving', async ({
  page,
  request,
}) => {
  const name = uniqueName('Kept workflow');
  const workflowId = await seedTriggerAndAgentWorkflow(request, name);
  await page.goto(`/workflow/${workflowId}`);
  await page.getByRole('button', { name: 'Workflow settings' }).click();
  const panel = page.getByRole('dialog');
  await panel.getByLabel('Name').fill('Never saved');

  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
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
  await expect(panel).toContainText('Input: First agent');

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
    'Input: First agent',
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
