import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import type {
  EmailThreadDetailResponse,
  EmailThreadSummary,
} from '../app/features/email/types';
import {
  ALPHA,
  BRAVO,
  stubMailbox,
  toDetail,
  toDraft,
  toSummary,
} from './autosave/email-stub';
import type { StubThread } from './autosave/email-stub';
import { test } from './fixtures';

const AGENT_ID = '01900000-0000-7000-8000-0000000000e1';

test.use({ viewport: { width: 1440, height: 900 } });

function buildThread(
  id: string,
  overrides: Partial<EmailThreadSummary> = {},
): EmailThreadSummary {
  return { ...toSummary(ALPHA), id, subject: `Subject ${id}`, ...overrides };
}

function row(page: Page, text: string) {
  return page.getByRole('listitem').filter({ hasText: text });
}

function rowButton(page: Page, text: string) {
  return row(page, text).getByRole('button', { name: new RegExp(text) });
}

/** The checkbox only takes clicks while its row is hovered or selecting. */
async function selectRow(page: Page, text: string) {
  await row(page, text).hover();
  await row(page, text).getByRole('checkbox').click();
}

function selectionBar(page: Page) {
  return page.getByRole('region', { name: 'Selection' });
}

function searchField(page: Page) {
  return page.getByRole('textbox', { name: 'Search mail' });
}

function filterButton(page: Page) {
  return page.getByRole('button', { name: 'Filter', exact: true });
}

function unreadDetail(thread: StubThread): EmailThreadDetailResponse {
  const detail = toDetail(thread);
  return {
    thread: { ...detail.thread, isUnread: true },
    messages: detail.messages.map((message) => ({
      ...message,
      isUnread: true,
    })),
  };
}

/** Opens the conversation and waits until it was marked as read. */
async function openUnreadThread(page: Page, subject: string) {
  const markedRead = page.waitForResponse((response) =>
    response.url().endsWith('/read'),
  );
  await rowButton(page, subject).click();
  await markedRead;
}

async function setUnreadFilterAgain(page: Page) {
  await filterButton(page).click();
  await page.getByRole('checkbox', { name: 'Unread' }).click();
  await page.keyboard.press('Escape');
}

async function openMail(page: Page, path = '/mail') {
  await page.goto(path);
  // Mail only opens in the private workspace, the worker starts in a shared one.
  await page
    .getByRole('button', { name: 'Switch to your private workspace' })
    .click();
}

test.describe('mail list', () => {
  test('toggles the read state with a button named after its effect', async ({
    page,
  }) => {
    await stubMailbox(page, {
      threads: [{ ...toSummary(ALPHA), isUnread: true }],
    });
    await openMail(page);
    const thread = row(page, ALPHA.subject);
    await expect(thread.getByText('Unread', { exact: true })).toHaveCount(1);

    await thread.hover();
    await thread.getByRole('button', { name: 'Mark as read' }).click();

    await expect(
      thread.getByRole('button', { name: 'Mark as unread' }),
    ).toBeVisible();
    await expect(thread.getByText('Unread', { exact: true })).toHaveCount(0);
  });

  test('replaces the search with a selection bar until cleared', async ({
    page,
  }) => {
    await stubMailbox(page);
    await openMail(page);

    await selectRow(page, ALPHA.subject);
    await expect(page.getByText('1 selected')).toBeVisible();
    await expect(searchField(page)).toHaveCount(0);
    await row(page, BRAVO.subject).getByRole('checkbox').click();
    await expect(page.getByText('2 selected')).toBeVisible();

    await page.getByRole('button', { name: 'Clear selection' }).click();

    await expect(searchField(page)).toBeVisible();
    await expect(
      row(page, ALPHA.subject).getByRole('checkbox'),
    ).not.toBeChecked();
  });

  test('moves the selection to trash after a confirm', async ({ page }) => {
    const mailbox = await stubMailbox(page);
    await openMail(page);
    await selectRow(page, ALPHA.subject);

    await selectionBar(page)
      .getByRole('button', { name: 'Move to trash' })
      .click();
    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toContainText('Move 1 thread to trash?');
    await dialog.getByRole('button', { name: 'Move to trash' }).click();

    await expect(row(page, ALPHA.subject)).toHaveCount(0);
    await expect(row(page, BRAVO.subject)).toBeVisible();
    await expect(searchField(page)).toBeVisible();
    expect(mailbox.bulkTrashed).toEqual([[ALPHA.threadId]]);
  });

  test('refuses to trash more than 50 threads at once', async ({ page }) => {
    const threads = Array.from({ length: 51 }, (_, index) =>
      buildThread(`row-${index}`),
    );
    await stubMailbox(page, { threads });
    await openMail(page);
    await selectRow(page, 'Subject row-0');

    await page.getByRole('checkbox', { name: 'Select all' }).click();

    await expect(page.getByText('51 selected')).toBeVisible();
    const trash = selectionBar(page).getByRole('button', {
      name: 'Move to trash',
    });
    await expect(trash).toBeDisabled();
    await trash.locator('..').hover();
    await expect(page.getByRole('tooltip')).toHaveText(
      'Select 50 or fewer to trash at once',
    );
  });

  test('adds filters, removes one chip and clears the rest', async ({
    page,
  }) => {
    await stubMailbox(page, {
      threads: [
        { ...toSummary(ALPHA), isUnread: true },
        { ...toSummary(BRAVO), isUnread: false },
      ],
    });
    await openMail(page);

    await filterButton(page).click();
    await page.getByRole('checkbox', { name: 'Unread' }).click();
    await expect(row(page, BRAVO.subject)).toHaveCount(0);
    await page.getByRole('checkbox', { name: 'Starred' }).click();
    await page.keyboard.press('Escape');
    await expect(page.getByText('No emails match these filters')).toBeVisible();

    await page.getByRole('button', { name: 'Remove Starred' }).click();
    await expect(row(page, ALPHA.subject)).toBeVisible();
    await expect(row(page, BRAVO.subject)).toHaveCount(0);

    await page.getByRole('button', { name: 'Clear', exact: true }).click();
    await expect(row(page, BRAVO.subject)).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Remove Unread' }),
    ).toHaveCount(0);
  });

  test('drops an opened thread once the unread filter is set again', async ({
    page,
  }) => {
    await stubMailbox(page, {
      threads: [
        { ...toSummary(ALPHA), isUnread: true },
        { ...toSummary(BRAVO), isUnread: false },
      ],
      details: [unreadDetail(ALPHA)],
    });
    await openMail(page, '/mail?unread=1');

    await openUnreadThread(page, ALPHA.subject);
    await expect(row(page, ALPHA.subject)).toBeVisible();

    await page.getByRole('button', { name: 'Remove Unread' }).click();
    await expect(row(page, BRAVO.subject)).toBeVisible();
    await setUnreadFilterAgain(page);

    await expect(row(page, ALPHA.subject)).toHaveCount(0);
    await expect(page.getByText('No emails match these filters')).toBeVisible();
  });

  test('drops an opened thread after more threads were loaded', async ({
    page,
  }) => {
    const unread = ['second', 'third', 'fourth'].map((id) =>
      buildThread(id, { isUnread: true, snippet: id }),
    );
    await stubMailbox(page, {
      threads: [{ ...toSummary(ALPHA), isUnread: true }, ...unread],
      details: [unreadDetail(ALPHA)],
      threadsPerPage: 2,
    });
    await openMail(page, '/mail?unread=1');

    await openUnreadThread(page, ALPHA.subject);
    await page.getByRole('button', { name: 'Load more' }).click();
    await expect(row(page, 'Subject fourth')).toBeVisible();
    await expect(row(page, ALPHA.subject)).toBeVisible();

    await page.getByRole('button', { name: 'Remove Unread' }).click();
    await expect(row(page, 'Subject fourth')).toHaveCount(0);
    await setUnreadFilterAgain(page);

    await expect(row(page, ALPHA.subject)).toHaveCount(0);
    await expect(row(page, 'Subject second')).toBeVisible();
  });

  test('searches all mail and brings the filters back afterwards', async ({
    page,
  }) => {
    const me = { email: 'me@example.com', name: 'Me Myself' };
    const anna = { email: 'anna@example.com', name: 'Anna' };
    await stubMailbox(page, {
      searchResults: [
        buildThread('inbox', {
          labelIds: ['INBOX'],
          participants: [me, anna],
        }),
        buildThread('sent', { labelIds: ['SENT'] }),
        buildThread('archived', { labelIds: [] }),
        buildThread('trashed', { labelIds: ['TRASH'] }),
      ],
    });
    await openMail(page, '/mail?unread=1');
    const chip = page.getByRole('button', { name: 'Remove Unread' });
    await expect(chip).toBeVisible();

    await searchField(page).fill('Subject');

    await expect(page.getByText('Results from all mail')).toBeVisible();
    await expect(chip).toHaveCount(0);
    await expect(filterButton(page)).toHaveCount(0);
    await expect(row(page, 'Subject inbox')).toContainText('Anna, me');
    await expect(
      row(page, 'Subject sent').getByText('Sent', { exact: true }),
    ).toBeVisible();
    await expect(
      row(page, 'Subject archived').getByText('Archive', { exact: true }),
    ).toBeVisible();
    await expect(
      row(page, 'Subject trashed').getByText('Trash', { exact: true }),
    ).toBeVisible();

    await page.getByRole('button', { name: 'Clear search' }).click();

    await expect(searchField(page)).toHaveValue('');
    await expect(searchField(page)).toBeFocused();
    await expect(chip).toBeVisible();
    await expect(filterButton(page)).toBeVisible();
  });

  test('leaves the filters out of Drafts and brings them back', async ({
    page,
  }) => {
    await stubMailbox(page, {
      threads: [
        { ...toSummary(ALPHA), isUnread: true },
        { ...toSummary(BRAVO), isUnread: false },
      ],
    });
    await openMail(page, '/mail?unread=1');
    const nav = page.getByRole('navigation', { name: 'Mail navigation' });
    const chip = page.getByRole('button', { name: 'Remove Unread' });
    await expect(chip).toBeVisible();

    await nav.getByRole('button', { name: /^Drafts/ }).click();

    await expect(row(page, BRAVO.draftSubject)).toBeVisible();
    await expect(filterButton(page)).toHaveCount(0);
    await expect(chip).toHaveCount(0);

    await nav.getByRole('button', { name: 'Inbox' }).click();

    await expect(chip).toBeVisible();
    await expect(filterButton(page)).toBeVisible();
    await expect(row(page, ALPHA.subject)).toBeVisible();
    await expect(row(page, BRAVO.subject)).toHaveCount(0);
  });

  test('says who wrote each draft and discards one', async ({ page }) => {
    await page.route(/\/workspace\/[^/]+\/agent\?/, (route) =>
      route.fulfill({
        json: { agents: [{ id: AGENT_ID, name: 'Inbox Agent' }] },
        headers: {
          'access-control-allow-origin': 'http://localhost:3100',
          'access-control-allow-credentials': 'true',
        },
      }),
    );
    await stubMailbox(page, {
      drafts: [
        { ...toDraft(ALPHA, 'ai'), agentId: AGENT_ID },
        { ...toDraft(BRAVO), to: [] },
        {
          ...toDraft(ALPHA, 'ai'),
          id: 'generating',
          subject: 'Re: Writing',
          status: 'generating',
        },
      ],
    });
    await openMail(page, '/mail?folder=drafts');

    await expect(row(page, ALPHA.draftSubject)).toContainText('Inbox Agent');
    await expect(row(page, BRAVO.draftSubject)).toContainText('You');
    await expect(row(page, BRAVO.draftSubject)).toContainText('No recipients');
    await expect(row(page, 'Re: Writing')).toContainText('Drafting…');

    await row(page, BRAVO.draftSubject).hover();
    await row(page, BRAVO.draftSubject)
      .getByRole('button', { name: 'Discard' })
      .click();

    await expect(row(page, BRAVO.draftSubject)).toHaveCount(0);
  });

  test('opens a thread from the keyboard', async ({ page }) => {
    await stubMailbox(page);
    await openMail(page);

    await rowButton(page, BRAVO.subject).press('Enter');

    await expect(page).toHaveURL(new RegExp(`/mail/${BRAVO.threadId}`));
    await expect(rowButton(page, BRAVO.subject)).toHaveAttribute(
      'aria-current',
      'true',
    );
  });
});
