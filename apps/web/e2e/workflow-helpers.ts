import { expect, type APIRequestContext } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { STORAGE_STATE_PATH } from '../playwright.config';

export const API_URL = 'http://localhost:3110';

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

export const createdWorkflowSchema = z.object({
  workflow: z.object({ id: z.string() }),
});

export function readWorkspaceId(): string {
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

export function uniqueName(prefix: string): string {
  return `${prefix} ${crypto.randomUUID().slice(0, 8)}`;
}

export async function seedAgent(request: APIRequestContext): Promise<string> {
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

export async function seedTriggerAndAgentWorkflow(
  request: APIRequestContext,
  name: string,
  trigger: Record<string, unknown> = { kind: 'manual' },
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
              data: { label: 'Start', config: trigger },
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
