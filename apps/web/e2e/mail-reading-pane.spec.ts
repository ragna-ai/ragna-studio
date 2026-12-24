import { expect, type Page } from '@playwright/test';
import type {
  EmailMessageDetail,
  EmailThreadDetailResponse,
} from '../app/features/email/types';
import { ALPHA, stubMailbox, toDetail } from './autosave/email-stub';
import { test } from './fixtures';

const AGENT_ID = '01900000-0000-7000-8000-0000000000e1';

test.use({ viewport: { width: 1440, height: 900 } });

function buildMessage(
  id: string,
  overrides: Partial<EmailMessageDetail> = {},
): EmailMessageDetail {
  const [message] = toDetail(ALPHA).messages;
  if (!message) throw new Error('The stub thread has no message');
  return { ...message, id, ...overrides };
}

/** The messages are oldest first, like the API returns them. */
function buildDetail(
  messages: EmailMessageDetail[],
): EmailThreadDetailResponse {
  const { thread } = toDetail(ALPHA);
  return { thread: { ...thread, messageCount: messages.length }, messages };
}

const OLDER = buildMessage('older', {
  from: { email: 'olga@example.com', name: 'Olga Older' },
  snippet: 'The numbers from last week',
});

function readingPaneHeader(page: Page) {
  return page
    .locator('header')
    .filter({ has: page.getByRole('button', { name: 'Archive' }) });
}

function draftReplyButton(page: Page) {
  return page.getByRole('button', { name: 'Draft reply', exact: true });
}

function message(page: Page, sender: string) {
  return page.getByRole('article').filter({ hasText: sender });
}

async function openThread(page: Page) {
  await page.goto(`/mail/${ALPHA.threadId}`);
  // Mail only opens in the private workspace, the worker starts in a shared one.
  await page
    .getByRole('button', { name: 'Switch to your private workspace' })
    .click();
  await expect(
    page.getByRole('heading', { name: ALPHA.subject }),
  ).toBeVisible();
}

test.describe('mail reading pane', () => {
  test('toggles the read state with a button named after its effect', async ({
    page,
  }) => {
    await stubMailbox(page);
    await openThread(page);
    const header = readingPaneHeader(page);

    await header.getByRole('button', { name: 'Mark as unread' }).click();

    await expect(
      header.getByRole('button', { name: 'Mark as read' }),
    ).toBeVisible();
  });

  test('names the star button after its effect', async ({ page }) => {
    const detail = buildDetail([buildMessage('latest')]);
    await stubMailbox(page, {
      details: [{ ...detail, thread: { ...detail.thread, isStarred: true } }],
    });
    await openThread(page);
    const header = readingPaneHeader(page);

    await expect(
      header.getByRole('button', { name: 'Remove star' }),
    ).toBeVisible();
    await expect(
      header.getByRole('button', { name: 'Star', exact: true }),
    ).toHaveCount(0);
  });

  test('offers no Reply all when only the user is on the last message', async ({
    page,
  }) => {
    const latest = buildMessage('latest', {
      to: [{ email: 'Me@Example.com', name: null }],
    });
    await stubMailbox(page, { details: [buildDetail([latest])] });
    await openThread(page);

    await expect(
      page.getByRole('button', { name: 'Reply', exact: true }),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Reply all' })).toHaveCount(
      0,
    );
  });

  test('names every recipient and Cc of a message', async ({ page }) => {
    const latest = buildMessage('latest', {
      to: [
        { email: 'anna@example.com', name: 'Anna' },
        { email: 'ben@example.com', name: null },
      ],
      cc: [
        { email: 'cora@example.com', name: 'Cora' },
        { email: 'dan@example.com', name: 'Dan' },
      ],
    });
    await stubMailbox(page, { details: [buildDetail([latest])] });
    await openThread(page);

    await expect(
      page.getByText('To: Anna, ben@example.com · Cc: Cora, Dan'),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Reply all' })).toBeVisible();
  });

  test('shows the snippet of a collapsed message, which opens and closes', async ({
    page,
  }) => {
    await stubMailbox(page, {
      details: [buildDetail([OLDER, buildMessage('latest')])],
    });
    await openThread(page);
    const older = message(page, 'Olga Older');

    await expect(older).toContainText('The numbers from last week');
    await older.getByRole('button', { expanded: false }).click();

    await expect(older.getByRole('button', { expanded: true })).toBeVisible();
    await expect(older).not.toContainText('The numbers from last week');

    await older.getByRole('button', { expanded: true }).click();

    await expect(older).toContainText('The numbers from last week');
  });

  test('counts the messages from two on', async ({ page }) => {
    await stubMailbox(page, {
      details: [buildDetail([OLDER, buildMessage('latest')])],
    });
    await openThread(page);

    await expect(page.getByText('2 messages')).toBeVisible();
  });

  test('leaves out the count of a single message', async ({ page }) => {
    await stubMailbox(page);
    await openThread(page);

    await expect(page.getByRole('article')).toHaveCount(1);
    await expect(page.getByText(/^\d+ messages?$/)).toHaveCount(0);
  });

  test('offers no new draft while the thread has one', async ({ page }) => {
    await stubMailbox(page);
    await openThread(page);

    await expect(page.getByPlaceholder('Subject')).toHaveValue(
      ALPHA.draftSubject,
    );
    await expect(draftReplyButton(page)).toHaveCount(0);
  });

  test('has the default agent draft a reply', async ({ page }) => {
    await page.route(/\/workspace\/[^/]+\/agent\?/, (route) =>
      route.fulfill({
        json: { agents: [{ id: AGENT_ID, name: 'Inbox Agent' }] },
        headers: {
          'access-control-allow-origin': 'http://localhost:3100',
          'access-control-allow-credentials': 'true',
        },
      }),
    );
    const mailbox = await stubMailbox(page, {
      drafts: [],
      defaultAgentId: AGENT_ID,
    });
    await openThread(page);

    await draftReplyButton(page).click();
    await expect(page.getByRole('combobox', { name: 'Agent' })).toContainText(
      'Inbox Agent',
    );
    await page.getByRole('button', { name: 'Create draft' }).click();

    await expect(page.getByText('is drafting a reply…')).toBeVisible();
    await expect(draftReplyButton(page)).toHaveCount(0);
    expect(mailbox.triggeredDrafts).toEqual([
      {
        threadId: ALPHA.threadId,
        replyToMessageId: `${ALPHA.threadId}-message`,
        agentId: AGENT_ID,
      },
    ]);
  });
});
