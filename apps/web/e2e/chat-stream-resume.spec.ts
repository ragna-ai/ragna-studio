import { expect } from '@playwright/test';
import type { APIRequestContext, Page } from '@playwright/test';
import { z } from 'zod';
import { test } from './fixtures';
import { readWorkspaceId } from './worker-accounts';

const API_URL = 'http://localhost:3110';
const SCRIPTED_REPLY = 'scripted model output';
const CHAT_URL = /\/chat\/[0-9a-f-]{36}$/;

const modelsResponseSchema = z.object({
  models: z.array(z.object({ id: z.string() })),
});
const frameSchema = z.object({ type: z.string() });

async function seedAgent(
  request: APIRequestContext,
  name: string,
): Promise<void> {
  const modelsResponse = await request.get(`${API_URL}/aimodel`);
  expect(modelsResponse.ok()).toBe(true);
  const { models } = modelsResponseSchema.parse(await modelsResponse.json());
  const model = models[0];
  if (!model) throw new Error('no AI model seeded');

  const response = await request.post(
    `${API_URL}/workspace/${readWorkspaceId()}/agent`,
    {
      data: {
        name,
        description: 'Seeded by the chat stream resume e2e',
        systemPrompt: 'You are a helpful assistant for end-to-end tests.',
        aiModelId: model.id,
      },
    },
  );
  expect(response.ok()).toBe(true);
}

function isChunkFrame(message: string | Buffer): boolean {
  const frame = frameSchema.safeParse(
    (() => {
      try {
        return JSON.parse(message.toString());
      } catch {
        return null;
      }
    })(),
  );
  return frame.success && frame.data.type === 'chunk';
}

async function sendFirstMessage(page: Page, agentName: string, text: string) {
  await page.goto('/chat');
  await page.getByRole('combobox').click();
  await page.getByRole('option', { name: agentName }).click();
  await page.getByPlaceholder(`Ask ${agentName}`).fill(text);
  await page.getByRole('button', { name: 'Send' }).click();
}

async function expectSingleReply(page: Page, message: string) {
  const messages = page.getByRole('region', { name: 'Messages' });
  await expect(
    messages.getByText(SCRIPTED_REPLY, { exact: true }).first(),
  ).toBeVisible();
  await expect(messages.getByText(message, { exact: true })).toHaveCount(1);
  await expect(page.getByText('Reply interrupted')).toHaveCount(0);
}

test('a reply survives the socket dropping after its first chunk', async ({
  page,
  request,
}) => {
  const agentName = `Resume agent ${crypto.randomUUID().slice(0, 8)}`;
  const message = `Drop message ${crypto.randomUUID().slice(0, 8)}`;
  await seedAgent(request, agentName);

  // Only the first connection drops; the reconnect passes every frame.
  let isDropped = false;
  await page.routeWebSocket(/\/ws$/, (pageSocket) => {
    const serverSocket = pageSocket.connectToServer();
    const dropsAfterFirstChunk = !isDropped;
    let isClosed = false;
    pageSocket.onMessage((frame) => serverSocket.send(frame));
    serverSocket.onMessage((frame) => {
      if (isClosed) return;
      pageSocket.send(frame);
      if (!dropsAfterFirstChunk || !isChunkFrame(frame)) return;
      isDropped = true;
      isClosed = true;
      pageSocket.close();
      serverSocket.close();
    });
  });

  await sendFirstMessage(page, agentName, message);

  await expect(page).toHaveURL(CHAT_URL);
  await expectSingleReply(page, message);
  expect(isDropped).toBe(true);
});

test('a reply shows after reloading the page while it was still arriving', async ({
  page,
  request,
}) => {
  const agentName = `Reload agent ${crypto.randomUUID().slice(0, 8)}`;
  const message = `Reload message ${crypto.randomUUID().slice(0, 8)}`;
  await seedAgent(request, agentName);

  let isHolding = true;
  let markChunkHeld: () => void = () => {};
  const chunkHeld = new Promise<void>((resolve) => {
    markChunkHeld = resolve;
  });
  await page.routeWebSocket(/\/ws$/, (pageSocket) => {
    const serverSocket = pageSocket.connectToServer();
    pageSocket.onMessage((frame) => serverSocket.send(frame));
    serverSocket.onMessage((frame) => {
      if (isChunkFrame(frame) && isHolding) {
        markChunkHeld();
        return;
      }
      pageSocket.send(frame);
    });
  });

  await sendFirstMessage(page, agentName, message);
  await expect(page).toHaveURL(CHAT_URL);
  await chunkHeld;
  isHolding = false;
  await page.reload();

  await expectSingleReply(page, message);
});
