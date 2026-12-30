import { expect } from '@playwright/test';
import type { APIRequestContext, Page } from '@playwright/test';
import { z } from 'zod';
import { readWorkspaceId } from '../worker-accounts';

const API_URL = 'http://localhost:3110';

const documentResponseSchema = z.object({
  document: z.object({ id: z.string() }),
});
const taskResponseSchema = z.object({ task: z.object({ id: z.string() }) });

export const AUTOSAVE_DELAY_MS = 2000;
export const AUTOSAVE_MAX_WAIT_MS = 10_000;

export function uniqueText(prefix: string): string {
  return `${prefix} ${crypto.randomUUID().slice(0, 8)}`;
}

export async function seedDocument(
  request: APIRequestContext,
  title: string,
): Promise<string> {
  const response = await request.post(
    `${API_URL}/workspace/${readWorkspaceId()}/document`,
    { data: { title, folderId: null } },
  );
  expect(response.ok()).toBe(true);
  return documentResponseSchema.parse(await response.json()).document.id;
}

export async function seedTask(
  request: APIRequestContext,
  title: string,
  parentTaskId?: string,
): Promise<string> {
  const response = await request.post(
    `${API_URL}/workspace/${readWorkspaceId()}/task`,
    { data: { title, parentTaskId } },
  );
  expect(response.ok()).toBe(true);
  return taskResponseSchema.parse(await response.json()).task.id;
}

/** The save requests to one resource, matched by its API path. */
export function savePattern(resource: 'document' | 'task', id: string): string {
  return `${API_URL}/workspace/${readWorkspaceId()}/${resource}/${id}`;
}

/** Collects the bodies of every PATCH to the pattern. */
export function trackSaves(page: Page, pattern: string): string[] {
  const bodies: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'PATCH' && request.url() === pattern) {
      bodies.push(request.postData() ?? '');
    }
  });
  return bodies;
}

/** Answers every save with an invalid-request error, which is never retried. */
export async function rejectSaves(page: Page, pattern: string) {
  await page.route(pattern, (route) => {
    if (route.request().method() !== 'PATCH') {
      return route.fallback();
    }
    return route.fulfill({
      status: 400,
      contentType: 'application/problem+json',
      body: JSON.stringify({ type: 'about:blank', title: 'Bad Request' }),
    });
  });
}

export async function stopRejectingSaves(page: Page, pattern: string) {
  await page.unroute(pattern);
}

/** Holds the first `count` saves until `release` is called. */
export async function holdSaves(page: Page, pattern: string, count: number) {
  let held = 0;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(pattern, async (route) => {
    if (route.request().method() !== 'PATCH' || held >= count) {
      return route.fallback();
    }
    held += 1;
    await gate;
    return route.continue();
  });
  return release;
}

export async function typeInEditor(page: Page, text: string) {
  await page.locator('[contenteditable="true"]').first().click();
  await page.keyboard.type(text);
}

export function saveStatusButton(page: Page, name: string) {
  return page.getByRole('banner').getByRole('button', { name });
}
