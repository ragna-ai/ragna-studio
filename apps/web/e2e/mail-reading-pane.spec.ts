import { expect } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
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

const IMAGE_HOST = 'https://images.test';
const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWpW6gAAAABJRU5ErkJggg==',
  'base64',
);

/** Answers every request to the image host and records its path. */
async function recordRemoteRequests(page: Page): Promise<string[]> {
  const paths: string[] = [];
  await page.route(`${IMAGE_HOST}/**`, (route) => {
    paths.push(new URL(route.request().url()).pathname);
    return route.fulfill({ contentType: 'image/png', body: PIXEL });
  });
  return paths;
}

function emailBody(html: string) {
  return { body: { text: 'Newsletter', html } };
}

function remoteImage(name: string) {
  return emailBody(
    `<p>Newsletter</p><img src="${IMAGE_HOST}/${name}.png" alt="${name}">`,
  );
}

function emailFrame(scope: Locator) {
  return scope.getByTitle('Email content').contentFrame();
}

function blockedImagesNotice(scope: Locator) {
  return scope.getByRole('alert').filter({ hasText: 'Images are blocked' });
}

async function loadImages(scope: Locator) {
  await scope.getByRole('button', { name: 'Load images' }).click();
}

async function expectImageShown(scope: Locator, name: string) {
  await expect(emailFrame(scope).getByAltText(name)).toHaveJSProperty(
    'naturalWidth',
    1,
  );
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

  test('blocks a remote image and says so above the email', async ({
    page,
  }) => {
    const requests = await recordRemoteRequests(page);
    const latest = buildMessage('latest', remoteImage('banner'));
    await stubMailbox(page, { details: [buildDetail([latest])] });
    await openThread(page);
    const article = page.getByRole('article');

    await expect(blockedImagesNotice(article)).toBeVisible();
    expect(requests).toEqual([]);
  });

  const EMAILS_WITHOUT_REMOTE_IMAGES = [
    {
      kind: 'without remote images',
      html: '<p>Newsletter</p><img src="cid:logo@example.com" alt="logo">',
    },
    {
      kind: 'whose only remote content is a font',
      html: `<html><head><style>@font-face { font-family: Remote; src: url(${IMAGE_HOST}/font.woff2); } p { font-family: Remote; }</style></head><body><p>Newsletter</p></body></html>`,
    },
  ];

  for (const { kind, html } of EMAILS_WITHOUT_REMOTE_IMAGES) {
    test(`requests nothing and shows no notice for an email ${kind}`, async ({
      page,
    }) => {
      const requests = await recordRemoteRequests(page);
      const latest = buildMessage('latest', emailBody(html));
      await stubMailbox(page, { details: [buildDetail([latest])] });
      await openThread(page);
      const article = page.getByRole('article');

      const text = emailFrame(article).getByText('Newsletter');
      await expect(text).toBeVisible();
      await text.evaluate(() => document.fonts.ready);

      await expect(blockedImagesNotice(article)).toHaveCount(0);
      expect(requests).toEqual([]);
    });
  }

  test('loads the images of one message until the user leaves the thread', async ({
    page,
  }) => {
    const requests = await recordRemoteRequests(page);
    const older = { ...OLDER, ...remoteImage('older') };
    const latest = buildMessage('latest', remoteImage('latest'));
    await stubMailbox(page, { details: [buildDetail([older, latest])] });
    await openThread(page);
    const olderArticle = message(page, 'Olga Older');
    const latestArticle = message(page, 'alpha@example.com');
    await olderArticle.getByRole('button', { expanded: false }).click();
    await expect(blockedImagesNotice(olderArticle)).toBeVisible();
    await expect(blockedImagesNotice(latestArticle)).toBeVisible();

    const imageRequest = page.waitForRequest(`${IMAGE_HOST}/latest.png`);
    await loadImages(latestArticle);

    // The image host must not learn where the app runs.
    expect((await imageRequest).headers()).not.toHaveProperty('referer');
    await expectImageShown(latestArticle, 'latest');
    await expect(blockedImagesNotice(latestArticle)).toHaveCount(0);
    await expect(blockedImagesNotice(olderArticle)).toBeVisible();
    expect(requests).toEqual(['/latest.png']);

    await latestArticle.getByRole('button', { expanded: true }).click();
    await latestArticle.getByRole('button', { expanded: false }).click();

    await expectImageShown(latestArticle, 'latest');
    await expect(blockedImagesNotice(latestArticle)).toHaveCount(0);

    await page.getByRole('button', { name: /Thread Bravo/ }).click();
    await expect(
      page.getByRole('heading', { name: 'Thread Bravo' }),
    ).toBeVisible();
    const requestsBeforeReturn = requests.length;
    await page.getByRole('button', { name: /Thread Alpha/ }).click();

    await expect(blockedImagesNotice(latestArticle)).toBeVisible();
    expect(requests).toHaveLength(requestsBeforeReturn);
  });
});
