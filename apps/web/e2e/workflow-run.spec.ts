import { expect } from '@playwright/test';
import type { APIRequestContext, Page, Response } from '@playwright/test';
import { test } from './fixtures';
import { readWorkspaceId } from './worker-accounts';
import { z } from 'zod';
import {
  API_URL,
  seedTriggerAndAgentWorkflow,
  uniqueName,
} from './workflow-helpers';

const createdRunSchema = z.object({ run: z.object({ id: z.string() }) });

const TRIGGER_STEP = {
  nodeId: 'trigger-1',
  status: 'completed',
  input: null,
  output: 'Started',
  trace: null,
  error: null,
  startedAt: '2026-12-02T09:15:00.000Z',
  finishedAt: '2026-12-02T09:15:01.000Z',
};

const AGENT_STEP = {
  nodeId: 'agent-1',
  input: 'Started',
  output: null,
  trace: null,
  error: 'The agent timed out',
  startedAt: '2026-12-02T09:15:01.000Z',
  finishedAt: '2026-12-02T09:15:05.000Z',
};

interface SeededRuns {
  workflowId: string;
  runIds: string[];
}

async function seedPublishedRuns(
  request: APIRequestContext,
): Promise<SeededRuns> {
  const workflowId = await seedTriggerAndAgentWorkflow(
    request,
    uniqueName('Run view workflow'),
  );
  const base = `${API_URL}/workspace/${readWorkspaceId()}/workflow/${workflowId}`;
  const published = await request.post(`${base}/publish`);
  expect(published.ok(), await published.text()).toBe(true);
  const runIds: string[] = [];
  for (const input of ['first run', 'second run']) {
    const response = await request.post(`${base}/run`, { data: { input } });
    expect(response.ok(), await response.text()).toBe(true);
    runIds.push(createdRunSchema.parse(await response.json()).run.id);
  }
  return { workflowId, runIds };
}

/** No worker runs in e2e, so the run response gets the status and steps a worker would have written. */
async function stubRunState(page: Page, status: 'failed' | 'running') {
  const agentStatus = status === 'failed' ? 'failed' : 'running';
  await page.route(/\/workflow\/[^/]+\/run\/[^/]+$/, async (route) => {
    const request = route.request();
    if (request.method() !== 'GET' || request.resourceType() === 'document') {
      await route.fallback();
      return;
    }
    const response = await route.fetch();
    const body = z
      .object({ run: z.record(z.string(), z.unknown()) })
      .parse(await response.json());
    await route.fulfill({
      response,
      json: {
        run: {
          ...body.run,
          status,
          startedAt: '2026-12-02T09:15:00.000Z',
          finishedAt: status === 'failed' ? '2026-12-02T09:15:05.000Z' : null,
          steps: [TRIGGER_STEP, { ...AGENT_STEP, status: agentStatus }],
        },
      },
    });
  });
}

test('opens the failed step in the side panel on the first visit', async ({
  page,
  request,
}) => {
  const { workflowId, runIds } = await seedPublishedRuns(request);
  await stubRunState(page, 'failed');

  await page.goto(`/workflow/${workflowId}/run/${runIds[0]}`);

  const panel = page.getByRole('dialog');
  await expect(panel).toContainText('First agent');
  await expect(page.getByRole('banner')).toContainText('Open editor');
  await expect(page.getByText(/^By hand · .* · 5 s$/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cancel run' })).toBeHidden();
});

test('walks to the previous and next step', async ({ page, request }) => {
  const { workflowId, runIds } = await seedPublishedRuns(request);
  await stubRunState(page, 'failed');
  await page.goto(`/workflow/${workflowId}/run/${runIds[0]}`);
  const panel = page.getByRole('dialog');
  await expect(panel).toContainText('First agent');
  await expect(panel.getByRole('button', { name: 'Next step' })).toBeDisabled();

  await panel.getByRole('button', { name: 'Previous step' }).click();

  await expect(panel).not.toContainText('First agent');
  await expect(
    panel.getByRole('button', { name: 'Previous step' }),
  ).toBeDisabled();
});

test('does not reopen the step panel after it was closed while the run polls', async ({
  page,
  request,
}) => {
  const { workflowId, runIds } = await seedPublishedRuns(request);
  await stubRunState(page, 'running');
  await page.goto(`/workflow/${workflowId}/run/${runIds[0]}`);
  const panel = page.getByRole('dialog');
  await expect(panel).toContainText('First agent');
  await expect(page.getByRole('button', { name: 'Cancel run' })).toBeVisible();

  await panel.getByRole('button', { name: 'Close' }).click();
  await expect(panel).toBeHidden();

  const isRunPoll = (response: Response) =>
    response.request().method() === 'GET' &&
    response.url().endsWith(`/run/${runIds[0]}`) &&
    response.request().resourceType() !== 'document';
  await page.waitForResponse(isRunPoll);
  await page.waitForResponse(isRunPoll);
  await expect(panel).toBeHidden();
});

test('lists the runs and highlights the current one', async ({
  page,
  request,
}) => {
  const { workflowId, runIds } = await seedPublishedRuns(request);
  await stubRunState(page, 'failed');
  await page.goto(`/workflow/${workflowId}/run/${runIds[0]}`);
  await expect(page.getByRole('dialog')).toContainText('First agent');

  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await page.getByRole('button', { name: 'Runs' }).click();

  const panel = page.getByRole('dialog');
  await expect(panel).toContainText('Runs');
  await expect(panel.getByRole('link')).toHaveCount(2);
  const current = panel.locator('a[aria-current="page"]');
  await expect(current).toHaveCount(1);
  await expect(current).toContainText('first run');
});

test('swaps the runs list for a step in the same sheet', async ({
  page,
  request,
}) => {
  const { workflowId, runIds } = await seedPublishedRuns(request);
  await stubRunState(page, 'failed');
  await page.goto(`/workflow/${workflowId}/run/${runIds[0]}`);
  const panel = page.getByRole('dialog');
  await expect(panel).toContainText('First agent');
  await panel.getByRole('button', { name: 'Close' }).click();
  await expect(panel).toHaveCount(0);
  await page.getByRole('button', { name: 'Runs' }).click();
  await expect(panel.getByRole('link')).toHaveCount(2);

  await page.getByText('First agent', { exact: true }).click();

  await expect(panel).toHaveCount(1);
  await expect(panel).toContainText('Step 1 · Agent');
  await expect(panel.getByRole('link')).toHaveCount(0);

  await panel.getByRole('button', { name: 'Close' }).click();
  await expect(panel).toHaveCount(0);
});

test('opens the first step once a run that just started reaches it', async ({
  page,
  request,
}) => {
  const { workflowId, runIds } = await seedPublishedRuns(request);
  let hasStarted = false;
  await page.route(/\/workflow\/[^/]+\/run\/[^/]+$/, async (route) => {
    const routed = route.request();
    if (routed.method() !== 'GET' || routed.resourceType() === 'document') {
      await route.fallback();
      return;
    }
    const response = await route.fetch();
    if (!hasStarted) {
      hasStarted = true;
      await route.fulfill({ response });
      return;
    }
    const body = z
      .object({ run: z.record(z.string(), z.unknown()) })
      .parse(await response.json());
    await route.fulfill({
      response,
      json: {
        run: {
          ...body.run,
          status: 'running',
          startedAt: '2026-12-02T09:15:00.000Z',
          steps: [{ ...AGENT_STEP, status: 'running', error: null }],
        },
      },
    });
  });

  await page.goto(`/workflow/${workflowId}/run/${runIds[0]}`);

  await expect(page.getByRole('dialog')).toContainText('First agent');
});
