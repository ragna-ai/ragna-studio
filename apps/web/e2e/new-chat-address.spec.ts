import { expect } from '@playwright/test';
import type { APIRequestContext, Page } from '@playwright/test';
import { z } from 'zod';
import { test as baseTest } from './fixtures';
import { readWorkspaceId } from './worker-accounts';

const test = baseTest.extend<{ pageErrors: Error[] }>({
  pageErrors: [
    async ({ page }, use) => {
      const pageErrors: Error[] = [];
      page.on('pageerror', (error) => pageErrors.push(error));
      await use(pageErrors);
      expect(pageErrors).toEqual([]);
    },
    { auto: true },
  ],
});

const API_URL = 'http://localhost:3110';
const SCRIPTED_REPLY = 'scripted model output';
const CHAT_URL = /\/chat\/[0-9a-f-]{36}$/;

const modelsResponseSchema = z.object({
  models: z.array(z.object({ id: z.string() })),
});
const agentResponseSchema = z.object({ agent: z.object({ id: z.string() }) });
const chatResponseSchema = z.object({ chat: z.object({ id: z.string() }) });

function workspaceUrl(path: string): string {
  return `${API_URL}/workspace/${readWorkspaceId()}${path}`;
}

function uniqueName(prefix: string): string {
  return `${prefix} ${crypto.randomUUID().slice(0, 8)}`;
}

async function seedAgent(
  request: APIRequestContext,
  name: string,
): Promise<void> {
  const modelsResponse = await request.get(`${API_URL}/aimodel`);
  expect(modelsResponse.ok()).toBe(true);
  const { models } = modelsResponseSchema.parse(await modelsResponse.json());
  const model = models[0];
  if (!model) {
    throw new Error('no AI model seeded');
  }
  const response = await request.post(workspaceUrl('/agent'), {
    data: {
      name,
      description: 'Seeded by the new chat address e2e',
      systemPrompt: 'You are a helpful assistant for end-to-end tests.',
      aiModelId: model.id,
    },
  });
  expect(response.ok()).toBe(true);
  agentResponseSchema.parse(await response.json());
}

async function seedChatWithTitle(
  request: APIRequestContext,
  agentName: string,
  title: string,
): Promise<string> {
  const agentsResponse = await request.get(workspaceUrl('/agent'));
  expect(agentsResponse.ok()).toBe(true);
  const agents = z
    .object({
      agents: z.array(z.object({ id: z.string(), name: z.string() })),
    })
    .parse(await agentsResponse.json()).agents;
  const agent = agents.find((candidate) => candidate.name === agentName);
  if (!agent) {
    throw new Error(`agent ${agentName} not found`);
  }
  const created = await request.post(workspaceUrl('/chat'), {
    data: { agentId: agent.id },
  });
  expect(created.ok()).toBe(true);
  const chatId = chatResponseSchema.parse(await created.json()).chat.id;
  const renamed = await request.patch(workspaceUrl(`/chat/${chatId}`), {
    data: { title },
  });
  expect(renamed.ok()).toBe(true);
  return chatId;
}

async function chooseAgent(page: Page, agentName: string) {
  await page.getByRole('combobox').click();
  await page.getByRole('option', { name: agentName }).click();
}

async function sendFirstMessage(page: Page, agentName: string, text: string) {
  await chooseAgent(page, agentName);
  await page.getByPlaceholder(`Ask ${agentName}`).fill(text);
  await page.getByRole('button', { name: 'Send' }).click();
}

async function openHistory(page: Page) {
  await page.getByRole('button', { name: 'History' }).click();
}

test('a new chat moves to its own address, keeps its reply and survives a reload', async ({
  page,
  request,
}) => {
  const agentName = uniqueName('Address agent');
  await seedAgent(request, agentName);
  const message = uniqueName('First message');

  await page.goto('/chat');
  await expect(page.getByText('New chat', { exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\/chat$/);

  await sendFirstMessage(page, agentName, message);

  await expect(page).toHaveURL(CHAT_URL);
  await expect(page.getByText(message, { exact: true })).toBeVisible();
  await expect(
    page.getByText(SCRIPTED_REPLY, { exact: true }).first(),
  ).toBeVisible();
  await expect(page).toHaveTitle(new RegExp(SCRIPTED_REPLY));
  await expect(
    page
      .getByRole('link', { name: SCRIPTED_REPLY })
      .and(page.locator('[aria-current="page"]')),
  ).toBeVisible();
  await expect(page.getByRole('banner')).toContainText(agentName);

  const chatUrl = page.url();
  await page.reload();
  await expect(page).toHaveURL(chatUrl);
  await expect(page.getByText(message, { exact: true })).toBeVisible();
});

test('going back after the first message returns to the previous page', async ({
  page,
  request,
}) => {
  const agentName = uniqueName('Back agent');
  await seedAgent(request, agentName);

  await page.goto('/agent');
  await page
    .getByRole('complementary')
    .getByRole('link', { name: 'Chat', exact: true })
    .click();
  await expect(page).toHaveURL(/\/chat$/);
  await sendFirstMessage(page, agentName, uniqueName('Back message'));
  await expect(page).toHaveURL(CHAT_URL);

  await page.goBack();

  await expect(page).toHaveURL(/\/agent$/);
});

test('opening another chat while the first message creates the chat keeps the opened chat', async ({
  page,
  request,
}) => {
  const agentName = uniqueName('Race agent');
  await seedAgent(request, agentName);
  const otherTitle = uniqueName('Other chat');
  const otherChatId = await seedChatWithTitle(request, agentName, otherTitle);

  let releaseCreate: () => void = () => {};
  const createReleased = new Promise<void>((resolve) => {
    releaseCreate = resolve;
  });
  await page.route('**/workspace/*/chat', async (route) => {
    if (route.request().method() !== 'POST') {
      await route.fallback();
      return;
    }
    await createReleased;
    await route.fallback();
  });

  await page.goto('/chat');
  await sendFirstMessage(page, agentName, uniqueName('Delayed message'));
  await openHistory(page);
  await page.getByRole('link', { name: otherTitle, exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/chat/${otherChatId}$`));

  const createResponse = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      response.url().endsWith('/chat'),
  );
  releaseCreate();
  await createResponse;

  await expect(page).toHaveURL(new RegExp(`/chat/${otherChatId}$`));
});

test('a new chat after a created chat is empty, and another chat shows only its own messages', async ({
  page,
  request,
}) => {
  const agentName = uniqueName('Switch agent');
  await seedAgent(request, agentName);
  const otherTitle = uniqueName('Empty chat');
  await seedChatWithTitle(request, agentName, otherTitle);
  const message = uniqueName('Switch message');

  await page.goto('/chat');
  await sendFirstMessage(page, agentName, message);
  await expect(page).toHaveURL(CHAT_URL);
  await expect(page.getByText(message, { exact: true })).toBeVisible();

  await openHistory(page);
  await page.getByRole('link', { name: otherTitle, exact: true }).click();
  await expect(page.getByText(message, { exact: true })).toHaveCount(0);

  await page.getByRole('link', { name: 'New chat', exact: true }).click();
  await expect(page).toHaveURL(/\/chat$/);
  await expect(page.getByText(message, { exact: true })).toHaveCount(0);
  await expect(page.getByRole('combobox')).toBeVisible();
});

test('an unknown chat address shows that the chat could not be loaded', async ({
  page,
}) => {
  const unknownChatId = `01990000-0000-7000-8000-${crypto.randomUUID().slice(-12)}`;

  await page.goto(`/chat/${unknownChatId}`);

  await expect(page).toHaveURL(new RegExp(`/chat/${unknownChatId}$`));
  await expect(page.getByRole('combobox')).toHaveCount(0);
  await expect(
    page.getByText(/error|failed|not found|couldn't/i).first(),
  ).toBeVisible();
});
