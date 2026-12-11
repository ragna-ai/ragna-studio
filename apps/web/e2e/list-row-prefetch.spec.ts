import type { APIRequestContext, Page } from '@playwright/test';
import { z } from 'zod';
import { expect, test } from './fixtures';
import {
  AUTOSAVE_DELAY_MS,
  holdSaves,
  savePattern,
  seedDocument,
  trackSaves,
  typeInEditor,
  uniqueText,
} from './autosave/helpers';
import { readWorkspaceId } from './worker-accounts';

const API_URL = 'http://localhost:3110';
const PREFETCH_DELAY_MS = 100;
const SETTLE_MS = 600;

const modelsResponseSchema = z.object({
  models: z.array(z.object({ id: z.string() })),
});
const createdAgentSchema = z.object({ agent: z.object({ id: z.string() }) });

interface SeededAgent {
  id: string;
  name: string;
}

type DetailResource = 'agent' | 'document';

async function createAgent(
  request: APIRequestContext,
  name: string,
): Promise<SeededAgent> {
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
        systemPrompt: 'You are a helpful assistant for end-to-end tests.',
        aiModelId: model.id,
      },
    },
  );
  expect(created.ok()).toBe(true);
  const { agent } = createdAgentSchema.parse(await created.json());
  return { id: agent.id, name };
}

function detailPath(
  agent: SeededAgent,
  resource: DetailResource = 'agent',
): string {
  return `/workspace/${readWorkspaceId()}/${resource}/${agent.id}`;
}

function countDetailRequests(
  page: Page,
  agent: SeededAgent,
  resource: DetailResource = 'agent',
): () => number {
  let count = 0;
  page.on('request', (request) => {
    const { pathname } = new URL(request.url());
    if (
      request.method() === 'GET' &&
      pathname === detailPath(agent, resource)
    ) {
      count += 1;
    }
  });
  return () => count;
}

function waitForDetailResponse(page: Page, agent: SeededAgent) {
  return page.waitForResponse(
    (response) =>
      response.request().method() === 'GET' &&
      new URL(response.url()).pathname === detailPath(agent),
  );
}

async function seedAgents(
  request: APIRequestContext,
  count: number,
): Promise<SeededAgent[]> {
  const prefix = `Prefetch ${crypto.randomUUID().slice(0, 8)}`;
  const agents: SeededAgent[] = [];
  for (let index = 0; index < count; index += 1) {
    agents.push(await createAgent(request, `${prefix} agent ${index}`));
  }
  return agents;
}

async function openList(page: Page, agents: SeededAgent[]): Promise<void> {
  await page.goto('/agent');
  for (const agent of agents) {
    await expect(page.getByRole('link', { name: agent.name })).toBeVisible();
  }
}

test('opens a record without a loading state after resting on its row', async ({
  page,
  request,
}) => {
  const [agent] = await seedAgents(request, 1);
  if (!agent) throw new Error('no agent seeded');
  const detailRequests = countDetailRequests(page, agent);
  await openList(page, [agent]);

  const prefetched = waitForDetailResponse(page, agent);
  await page.getByRole('link', { name: agent.name }).hover();
  await prefetched;
  await page.getByRole('link', { name: agent.name }).click();

  await page.waitForURL(`**/agent/${agent.id}`);
  await expect(page.getByText('Untitled agent')).toHaveCount(0);
  await expect(page.getByText(agent.name).first()).toBeVisible();
  expect(detailRequests()).toBe(1);
});

test('requests no record data while the pointer passes over rows', async ({
  page,
  request,
}) => {
  const agents = await seedAgents(request, 3);
  const counters = agents.map((agent) => countDetailRequests(page, agent));
  await openList(page, agents);

  // One synchronous pass, so a slow runner can't rest on a row past the delay.
  const names = agents.map((agent) => agent.name);
  await page.evaluate((rowNames) => {
    const links = rowNames.map((name) =>
      [...document.querySelectorAll('a')].find(
        (link) => link.textContent?.trim() === name,
      ),
    );
    for (const link of links) {
      if (!link) throw new Error('row link not found');
      link.dispatchEvent(
        new PointerEvent('pointerenter', { pointerType: 'mouse' }),
      );
      link.dispatchEvent(
        new PointerEvent('pointerleave', { pointerType: 'mouse' }),
      );
    }
  }, names);
  await page.waitForTimeout(PREFETCH_DELAY_MS + SETTLE_MS);

  expect(counters.map((count) => count())).toEqual([0, 0, 0]);
});

test('does not request fresh record data again when resting twice', async ({
  page,
  request,
}) => {
  const [agent] = await seedAgents(request, 1);
  if (!agent) throw new Error('no agent seeded');
  const detailRequests = countDetailRequests(page, agent);
  await openList(page, [agent]);
  const link = page.getByRole('link', { name: agent.name });

  const prefetched = waitForDetailResponse(page, agent);
  await link.hover();
  await prefetched;
  await page.mouse.move(0, 0);
  await link.hover();
  await page.waitForTimeout(PREFETCH_DELAY_MS + SETTLE_MS);

  expect(detailRequests()).toBe(1);
});

test('loads the record normally when the prefetch fails', async ({
  page,
  request,
}) => {
  const [agent] = await seedAgents(request, 1);
  if (!agent) throw new Error('no agent seeded');
  let failed = false;
  await page.route(`**${detailPath(agent)}`, async (route) => {
    if (failed || route.request().method() !== 'GET') {
      await route.continue();
      return;
    }
    failed = true;
    await route.fulfill({ status: 500, body: '{}' });
  });
  await openList(page, [agent]);

  const prefetched = waitForDetailResponse(page, agent);
  await page.getByRole('link', { name: agent.name }).hover();
  await prefetched;
  await page.getByRole('link', { name: agent.name }).click();

  await page.waitForURL(`**/agent/${agent.id}`);
  await expect(page.getByText(agent.name).first()).toBeVisible();
});

test('requests no record data when the browser asks to save data', async ({
  page,
  request,
}) => {
  const [agent] = await seedAgents(request, 1);
  if (!agent) throw new Error('no agent seeded');
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'connection', {
      value: {
        saveData: true,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      },
    });
  });
  const detailRequests = countDetailRequests(page, agent);
  await openList(page, [agent]);

  await page.getByRole('link', { name: agent.name }).hover();
  await page.waitForTimeout(PREFETCH_DELAY_MS + SETTLE_MS);

  expect(detailRequests()).toBe(0);
});

test('requests no record data when a touch crosses a row', async ({
  page,
  request,
}) => {
  const [agent] = await seedAgents(request, 1);
  if (!agent) throw new Error('no agent seeded');
  const detailRequests = countDetailRequests(page, agent);
  await openList(page, [agent]);

  await page
    .getByRole('link', { name: agent.name })
    .dispatchEvent('pointerenter', { pointerType: 'touch' });
  await page.waitForTimeout(PREFETCH_DELAY_MS + SETTLE_MS);

  expect(detailRequests()).toBe(0);
});

test('shows the saved content when opening a record with a save in flight', async ({
  page,
  request,
}) => {
  const title = uniqueText('Prefetch save');
  const documentId = await seedDocument(request, title);
  const document: SeededAgent = { id: documentId, name: title };
  const savedText = uniqueText('saved');
  const pattern = savePattern('document', documentId);
  const saves = trackSaves(page, pattern);
  const releaseSave = await holdSaves(page, pattern, 1);
  const detailRequests = countDetailRequests(page, document, 'document');
  await page.clock.install();
  await page.goto(`/document/${documentId}`);
  await typeInEditor(page, savedText);
  await page.clock.fastForward(AUTOSAVE_DELAY_MS);
  await expect.poll(() => saves.length).toBe(1);

  await page
    .getByRole('navigation', { name: 'breadcrumb' })
    .getByRole('link')
    .first()
    .click();
  await expect(page.getByRole('link', { name: title })).toBeVisible();
  const requestsBeforeResting = detailRequests();
  await page.getByRole('link', { name: title }).hover();
  await page.clock.fastForward(PREFETCH_DELAY_MS + SETTLE_MS);
  expect(detailRequests()).toBe(requestsBeforeResting);

  releaseSave();
  await page.getByRole('link', { name: title }).click();

  await expect(page.getByText(savedText)).toBeVisible();
});
