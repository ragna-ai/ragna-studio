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
  await page.getByRole('button', { name: 'Add step' }).last().click();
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

test('replaces the settings with the panel of a clicked step', async ({
  page,
  request,
}) => {
  const workflowId = await seedTriggerAndAgentWorkflow(
    request,
    uniqueName('Settings workflow'),
  );
  await page.goto(`/workflow/${workflowId}`);

  await page.getByRole('button', { name: 'Workflow settings' }).click();
  const panel = page.getByRole('dialog');
  await expect(panel.getByText('Workflow settings')).toBeVisible();

  await page.getByText('First agent', { exact: true }).click();

  await expect(panel).toContainText('Step 1 · Agent');
  await expect(panel.getByText('Workflow settings')).toHaveCount(0);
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
