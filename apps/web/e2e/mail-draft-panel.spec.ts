import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { EmailDraft } from '../app/features/email/types';
import { ALPHA, stubMailbox, toDetail, toDraft } from './autosave/email-stub';
import { AUTOSAVE_DELAY_MS, typeInEditor } from './autosave/helpers';
import { test } from './fixtures';

const AGENT_ID = '01900000-0000-7000-8000-0000000000e1';
const PETRA = { email: 'petra@example.com', name: 'Petra Schäfer' };
const CORA = { email: 'cora@example.com', name: 'Cora' };

test.use({ viewport: { width: 1440, height: 900 } });

function buildDraft(overrides: Partial<EmailDraft> = {}): EmailDraft {
  return { ...toDraft(ALPHA), ...overrides };
}

async function stubAgents(page: Page) {
  await page.route(/\/workspace\/[^/]+\/agent\?/, (route) =>
    route.fulfill({
      json: { agents: [{ id: AGENT_ID, name: 'Inbox Agent' }] },
      headers: {
        'access-control-allow-origin': 'http://localhost:3100',
        'access-control-allow-credentials': 'true',
      },
    }),
  );
}

async function openMail(page: Page, path = `/mail/${ALPHA.threadId}`) {
  await page.goto(path);
  // Mail only opens in the private workspace, the worker starts in a shared one.
  await page
    .getByRole('button', { name: 'Switch to your private workspace' })
    .click();
}

function subjectField(page: Page) {
  return page.getByPlaceholder('Subject');
}

function recipientInput(page: Page, field: 'To' | 'Cc' | 'Bcc') {
  return page.getByRole('textbox', { name: field, exact: true });
}

function addCcBccButton(page: Page) {
  return page.getByRole('button', { name: 'Add Cc Bcc' });
}

test.describe('mail draft panel', () => {
  test('names the agent and what it did for an agent draft', async ({
    page,
  }) => {
    await stubAgents(page);
    await stubMailbox(page, {
      drafts: [buildDraft({ origin: 'ai', agentId: AGENT_ID })],
    });
    await openMail(page);

    await expect(page.getByText('Inbox Agent')).toBeVisible();
    await expect(page.getByText('drafted a reply')).toBeVisible();
  });

  const titles = [
    { kind: 'reply', title: 'Your reply' },
    { kind: 'forward', title: 'Forward' },
  ] as const;
  for (const { kind, title } of titles) {
    test(`titles a ${kind} draft`, async ({ page }) => {
      await stubMailbox(page, { drafts: [buildDraft({ kind })] });
      await openMail(page);

      await expect(subjectField(page)).toBeVisible();
      // The header buttons carry the same words, but not in a span.
      await expect(
        page.locator('span').filter({ hasText: new RegExp(`^${title}$`) }),
      ).toBeVisible();
    });
  }

  test('titles a new message', async ({ page }) => {
    const draft = buildDraft({ kind: 'new', threadId: null });
    await stubMailbox(page, { drafts: [draft] });
    await openMail(page, `/mail/draft/${draft.id}`);

    await expect(page.getByText('New message')).toBeVisible();
    await expect(subjectField(page)).toBeVisible();
  });

  test('shows a note instead of the form while an agent writes', async ({
    page,
  }) => {
    await stubAgents(page);
    await stubMailbox(page, {
      drafts: [
        buildDraft({ origin: 'ai', agentId: AGENT_ID, status: 'generating' }),
      ],
    });
    await openMail(page);

    await expect(page.getByText('is drafting a reply…')).toBeVisible();
    await expect(page.getByText('Inbox Agent')).toBeVisible();
    await expect(
      page.getByText('Nothing is sent without your review.'),
    ).toBeVisible();
    await expect(subjectField(page)).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Send' })).toHaveCount(0);
  });

  test('names the chosen agent before the draft exists', async ({ page }) => {
    await stubAgents(page);
    await stubMailbox(page, { drafts: [], defaultAgentId: AGENT_ID });
    // Accepted, but the worker has not created the draft yet.
    await page.route(/\/email\/draft\/trigger$/, (route) =>
      route.fulfill({
        status: 202,
        headers: {
          'access-control-allow-origin': 'http://localhost:3100',
          'access-control-allow-credentials': 'true',
        },
      }),
    );
    await openMail(page);

    await page
      .getByRole('button', { name: 'Draft reply', exact: true })
      .click();
    await page.getByRole('button', { name: 'Create draft' }).click();

    await expect(page.getByText('is drafting a reply…')).toBeVisible();
    await expect(page.getByText('Inbox Agent')).toBeVisible();
  });

  test('keeps the names of recipients when only the text changes', async ({
    page,
  }) => {
    const mailbox = await stubMailbox(page, {
      drafts: [buildDraft({ to: [PETRA], cc: [CORA] })],
    });
    await page.clock.install();
    await openMail(page);
    await expect(page.getByText(PETRA.name)).toBeVisible();

    await typeInEditor(page, 'more ');
    await page.clock.fastForward(AUTOSAVE_DELAY_MS);

    await expect.poll(() => mailbox.patches.length).toBe(1);
    expect(mailbox.patches[0]?.body.to).toEqual([PETRA]);
    expect(mailbox.patches[0]?.body.cc).toEqual([CORA]);
  });

  test('saves a typed address without a name', async ({ page }) => {
    const mailbox = await stubMailbox(page, {
      drafts: [buildDraft({ to: [PETRA] })],
    });
    await page.clock.install();
    await openMail(page);

    // A reply opens with the cursor in its text, which would take the typing.
    await expect(page.locator('[contenteditable="true"]')).toBeFocused();
    await recipientInput(page, 'To').fill('new@example.com');
    await recipientInput(page, 'To').press('Enter');
    await page.clock.fastForward(AUTOSAVE_DELAY_MS);

    await expect
      .poll(() => mailbox.patches.at(-1)?.body.to)
      .toEqual([PETRA, { email: 'new@example.com', name: null }]);
  });

  test('removes a recipient by name', async ({ page }) => {
    await stubMailbox(page, { drafts: [buildDraft({ to: [PETRA] })] });
    await openMail(page);

    await page.getByRole('button', { name: `Remove ${PETRA.name}` }).click();

    await expect(page.getByText(PETRA.name)).toHaveCount(0);
  });

  test('opens Cc and Bcc on request', async ({ page }) => {
    await stubMailbox(page);
    await openMail(page);
    await expect(recipientInput(page, 'Cc')).toHaveCount(0);

    await addCcBccButton(page).click();

    await expect(recipientInput(page, 'Cc')).toBeFocused();
    await expect(recipientInput(page, 'Bcc')).toBeVisible();
    await expect(addCcBccButton(page)).toHaveCount(0);
  });

  test('starts with Cc and Bcc open when one of them is filled', async ({
    page,
  }) => {
    await stubMailbox(page, { drafts: [buildDraft({ bcc: [CORA] })] });
    await openMail(page);

    await expect(recipientInput(page, 'Cc')).toBeVisible();
    await expect(recipientInput(page, 'Bcc')).toBeVisible();
    await expect(addCcBccButton(page)).toHaveCount(0);
  });

  test('notes that a quoted message goes along', async ({ page }) => {
    await stubMailbox(page, {
      drafts: [buildDraft({ quotedHtml: '<p>Earlier</p>' })],
    });
    await openMail(page);

    await expect(
      page.getByText('The original message is included below your text.'),
    ).toBeVisible();
  });

  test('leaves the quote note out without a quote', async ({ page }) => {
    await stubMailbox(page);
    await openMail(page);

    await expect(subjectField(page)).toBeVisible();
    await expect(
      page.getByText('The original message is included below your text.'),
    ).toHaveCount(0);
  });

  test('offers uploading and the media library for attaching', async ({
    page,
  }) => {
    await stubMailbox(page);
    await openMail(page);

    await page.getByRole('button', { name: 'Attach files' }).click();

    await expect(
      page.getByRole('menuitem', { name: 'Upload files' }),
    ).toBeVisible();
    await expect(
      page.getByRole('menuitem', { name: 'From media library' }),
    ).toBeVisible();
  });

  const replacements = [
    {
      existing: 'reply',
      button: 'Forward',
      message:
        'This thread has an unsent reply. Starting a forward discards it.',
      confirm: 'Discard and forward',
    },
    {
      existing: 'forward',
      button: 'Reply',
      message:
        'This thread has an unsent forward. Starting a reply discards it.',
      confirm: 'Discard and reply',
    },
  ] as const;
  for (const { existing, button, message, confirm } of replacements) {
    test(`keeps the ${existing} draft when replacing it is cancelled`, async ({
      page,
    }) => {
      await stubMailbox(page, { drafts: [buildDraft({ kind: existing })] });
      await openMail(page);
      await expect(subjectField(page)).toBeVisible();

      await page.getByRole('button', { name: button, exact: true }).click();
      await expect(page.getByText(message)).toBeVisible();
      await expect(page.getByRole('button', { name: confirm })).toBeVisible();
      await page.getByRole('button', { name: 'Cancel' }).click();

      await expect(page.getByText(message)).toHaveCount(0);
      await expect(subjectField(page)).toHaveValue(ALPHA.draftSubject);
    });
  }

  test('opens a Reply all draft with the other To person in Cc, without a second save', async ({
    page,
  }) => {
    const me = { email: 'me@example.com', name: null };
    const detail = toDetail(ALPHA);
    const messages = detail.messages.map((message) => ({
      ...message,
      to: [me, CORA],
    }));
    const mailbox = await stubMailbox(page, {
      drafts: [],
      details: [{ ...detail, messages }],
    });
    await openMail(page);

    await page.getByRole('button', { name: 'Reply all', exact: true }).click();

    await expect(
      page.getByRole('button', { name: `Remove ${CORA.name}` }),
    ).toBeVisible();
    expect(mailbox.patches).toEqual([]);
  });

  test('says Saved after a save until the next edit', async ({ page }) => {
    await stubMailbox(page);
    await page.clock.install();
    await openMail(page);
    const saved = page.getByText('Saved', { exact: true });
    await expect(subjectField(page)).toBeVisible();
    await expect(saved).toHaveCount(0);

    await typeInEditor(page, 'first ');
    await page.clock.fastForward(AUTOSAVE_DELAY_MS);
    await expect(saved).toBeVisible();
    await page.clock.fastForward('00:10');
    await expect(saved).toBeVisible();

    await typeInEditor(page, 'second ');

    await expect(saved).toHaveCount(0);
  });
});
