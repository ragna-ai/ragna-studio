import { expect } from '@playwright/test';
import type { APIRequestContext } from '@playwright/test';
import { z } from 'zod';
import { readWorkspaceId } from './worker-accounts';

const API_URL = 'http://localhost:3110';

const modelsResponseSchema = z.object({
  models: z.array(z.object({ id: z.string() })),
});
const agentResponseSchema = z.object({ agent: z.object({ id: z.string() }) });

/** An agent that may run unattended, so it can work on a task. */
export async function seedApprovedAgent(
  request: APIRequestContext,
  name: string,
): Promise<string> {
  const modelsResponse = await request.get(`${API_URL}/aimodel`);
  const { models } = modelsResponseSchema.parse(await modelsResponse.json());
  const model = models[0];
  if (!model) {
    throw new Error('no AI model seeded');
  }
  const created = await request.post(
    `${API_URL}/workspace/${readWorkspaceId()}/agent`,
    {
      data: {
        name,
        description: 'Seeded by the e2e tests',
        systemPrompt: 'You are a helpful assistant for end-to-end tests.',
        aiModelId: model.id,
      },
    },
  );
  expect(created.ok()).toBe(true);
  const { agent } = agentResponseSchema.parse(await created.json());
  const approved = await request.post(
    `${API_URL}/workspace/${readWorkspaceId()}/agent/${agent.id}/unattended-approval`,
  );
  expect(approved.ok()).toBe(true);
  return agent.id;
}
