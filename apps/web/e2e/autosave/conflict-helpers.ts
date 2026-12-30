import { expect } from '@playwright/test';
import type { APIRequestContext, Page } from '@playwright/test';
import { z } from 'zod';
import { readWorkspaceId } from '../worker-accounts';
import { API_URL } from '../workflow-helpers';

export const CONFLICT_STATUS =
  'Not saved. There is a newer version. Click to choose.';

const socialPostResponseSchema = z.object({
  post: z.object({ id: z.string() }),
});

export async function seedSocialPost(
  request: APIRequestContext,
  content: string,
): Promise<string> {
  const response = await request.post(
    `${API_URL}/workspace/${readWorkspaceId()}/social-post`,
    { data: { content } },
  );
  expect(response.ok()).toBe(true);
  return socialPostResponseSchema.parse(await response.json()).post.id;
}

/** A second writer: saves a text behind the open page's back. */
export async function writeElsewhere(
  request: APIRequestContext,
  path: string,
  data: Record<string, string>,
) {
  const response = await request.patch(path, { data });
  expect(response.ok()).toBe(true);
}

export function conflictAlert(page: Page, title: string) {
  return page.getByRole('alert').filter({ hasText: title });
}

export async function loadNewVersion(page: Page, title: string) {
  await conflictAlert(page, title)
    .getByRole('button', { name: 'Load the new version' })
    .click();
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Load the new version' })
    .click();
}

export async function keepMine(page: Page, title: string) {
  await conflictAlert(page, title)
    .getByRole('button', { name: 'Keep mine' })
    .click();
}

/** What the browser reports when the user leaves the tab and comes back. */
export async function returnToTab(page: Page) {
  await page.evaluate(() => {
    for (const state of ['hidden', 'visible']) {
      Object.defineProperty(document, 'visibilityState', {
        value: state,
        configurable: true,
      });
      window.dispatchEvent(new Event('visibilitychange'));
    }
  });
}
