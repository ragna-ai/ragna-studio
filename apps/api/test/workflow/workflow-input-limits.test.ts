import { seedAuthenticatedUser, seedCreditAccount, truncateAllTables } from '@repo/testing';
import { beforeEach, describe, expect, test } from 'bun:test';
import { StatusCodes } from 'http-status-codes';
import * as z from 'zod';
import { app } from '../../src/app';
import { expectValidationProblem } from '../expect-validation-problem';

const DESCRIPTION_LIMIT = 1_000;
const RUN_INPUT_LIMIT = 30_000;

const MANUAL_TRIGGER_DEFINITION = {
  nodes: [
    {
      id: 'trigger-1',
      type: 'trigger',
      position: { x: 0, y: 0 },
      data: { label: 'Start', config: { kind: 'manual' } },
    },
  ],
  edges: [],
};

const createdSchema = z.object({ workflow: z.object({ id: z.string() }) });

function jsonRequest(cookieHeader: string, method: string, body: Record<string, unknown>) {
  return {
    method,
    headers: { cookie: cookieHeader, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  };
}

async function seedWorkflow() {
  const { userId, workspaceId, cookieHeader } = await seedAuthenticatedUser();
  const basePath = `/workspace/${workspaceId}/workflow`;
  const response = await app.request(
    basePath,
    jsonRequest(cookieHeader, 'POST', { name: 'Flow', definition: MANUAL_TRIGGER_DEFINITION }),
  );
  const { workflow } = createdSchema.parse(await response.json());
  return { userId, cookieHeader, basePath, workflowPath: `${basePath}/${workflow.id}` };
}

describe('workflow description and run input length limits', () => {
  beforeEach(async () => {
    await truncateAllTables();
  });

  async function createWithDescription(length: number) {
    const { cookieHeader, basePath } = await seedWorkflow();
    return app.request(
      basePath,
      jsonRequest(cookieHeader, 'POST', {
        name: 'Flow',
        description: 'a'.repeat(length),
        definition: MANUAL_TRIGGER_DEFINITION,
      }),
    );
  }

  async function updateDescription(length: number) {
    const { cookieHeader, workflowPath } = await seedWorkflow();
    return app.request(
      workflowPath,
      jsonRequest(cookieHeader, 'PATCH', { description: 'a'.repeat(length) }),
    );
  }

  async function runWithInput(length: number) {
    const { userId, cookieHeader, workflowPath } = await seedWorkflow();
    await seedCreditAccount({ userId, balanceMicroCredits: 10_000_000n });
    await app.request(`${workflowPath}/publish`, {
      method: 'POST',
      headers: { cookie: cookieHeader },
    });
    return app.request(
      `${workflowPath}/run`,
      jsonRequest(cookieHeader, 'POST', { input: 'a'.repeat(length) }),
    );
  }

  test('create accepts a description at the limit', async () => {
    const response = await createWithDescription(DESCRIPTION_LIMIT);

    expect(response.status).toBe(StatusCodes.CREATED);
  });

  test('create rejects a description over the limit', async () => {
    const response = await createWithDescription(DESCRIPTION_LIMIT + 1);

    await expectValidationProblem(response, { pointer: '#/description', rule: 'too_big' });
  });

  test('update accepts a description at the limit', async () => {
    const response = await updateDescription(DESCRIPTION_LIMIT);

    expect(response.status).toBe(StatusCodes.OK);
  });

  test('update rejects a description over the limit', async () => {
    const response = await updateDescription(DESCRIPTION_LIMIT + 1);

    await expectValidationProblem(response, { pointer: '#/description', rule: 'too_big' });
  });

  test('starts a run with an input at the limit', async () => {
    const response = await runWithInput(RUN_INPUT_LIMIT);

    expect(response.status).toBe(StatusCodes.CREATED);
  });

  test('rejects a run with an input over the limit', async () => {
    const response = await runWithInput(RUN_INPUT_LIMIT + 1);

    await expectValidationProblem(response, { pointer: '#/input', rule: 'too_big' });
  });
});
