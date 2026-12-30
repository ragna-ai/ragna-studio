import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { MailAttachmentMeta } from '@repo/mail/provider';
import type {
  EmailDraft,
  EmailDraftAttachment,
  MediaListItem,
  SendEmailResponse,
} from '../app/features/email/types';
import { ALPHA, BRAVO, stubMailbox, toDraft } from './autosave/email-stub';
import { warnsBeforeClosing } from './autosave/retry-helpers';
import { test } from './fixtures';

const OVER_LIMIT_BYTES = 26 * 1024 * 1024;
const FILES_QUESTION = 'Leave without the files?';
const TEXT_QUESTION = 'Leave without saving?';

function mediaItem(id: string, filename: string): MediaListItem {
  return {
    id,
    filename,
    mimeType: 'application/pdf',
    size: 2048,
    createdAt: '2026-01-01T12:00:00.000Z',
  };
}

const OFFER = mediaItem('01900000-0000-7000-8000-0000000000f1', 'offer.pdf');
const PLAN = mediaItem('01900000-0000-7000-8000-0000000000f2', 'plan.pdf');

async function stubMediaLibrary(page: Page, media: MediaListItem[]) {
  await page.route(/\/workspace\/[^/]+\/media$/, (route) =>
    route.fulfill({
      json: { media },
      headers: {
        'access-control-allow-origin': 'http://localhost:3100',
        'access-control-allow-credentials': 'true',
      },
    }),
  );
}

async function openMail(page: Page) {
  await page.goto(`/mail/${ALPHA.threadId}`);
  // Mail only opens in the private workspace, the worker starts in a shared one.
  await page
    .getByRole('button', { name: 'Switch to your private workspace' })
    .click();
  // A reply opens with the cursor in its text. Filling another field earlier would lose focus to it.
  await expect(page.locator('[contenteditable="true"]')).toBeFocused();
}

async function openOtherThread(page: Page) {
  await page.getByRole('listitem').filter({ hasText: BRAVO.subject }).click();
}

function leaveDialog(page: Page) {
  return page.getByRole('alertdialog');
}

async function expectOtherThreadOpen(page: Page) {
  await expect(page).toHaveURL(new RegExp(`/mail/${BRAVO.threadId}`));
  await expect(page.getByPlaceholder('Subject')).toHaveValue(
    BRAVO.draftSubject,
  );
  await expect(leaveDialog(page)).toHaveCount(0);
}

async function chooseAttachSource(page: Page, source: string) {
  await page.getByRole('button', { name: 'Attach files' }).click();
  await page.getByRole('menuitem', { name: source }).click();
}

async function uploadFile(page: Page, name: string, bytes: number) {
  const chooser = page.waitForEvent('filechooser');
  await chooseAttachSource(page, 'Upload files');
  const fileChooser = await chooser;
  await fileChooser.setFiles({
    name,
    mimeType: 'application/pdf',
    buffer: Buffer.alloc(bytes),
  });
}

function removeButton(page: Page, name: string) {
  return page.getByRole('button', { name: `Remove ${name}` });
}

function limitError(page: Page) {
  return page.getByRole('alert').filter({ hasText: 'in total' });
}

function sendButton(page: Page) {
  return page.getByRole('button', { name: 'Send', exact: true });
}

/** The mail stub has no answer for a send. Returns the address of every send. */
async function stubSend(page: Page): Promise<string[]> {
  const sends: string[] = [];
  const response: SendEmailResponse = {
    messageId: 'sent-message',
    threadId: ALPHA.threadId,
  };
  await page.route(/\/email\/draft\/[^/]+\/send$/, (route) => {
    sends.push(route.request().url());
    return route.fulfill({
      json: response,
      headers: {
        'access-control-allow-origin': 'http://localhost:3100',
        'access-control-allow-credentials': 'true',
      },
    });
  });
  return sends;
}

function draftAttachment(id: string, filename: string): EmailDraftAttachment {
  return {
    id,
    filename,
    mimeType: 'application/pdf',
    size: 2048,
    contentId: null,
    inline: false,
  };
}

const INVOICE = draftAttachment('attachment-invoice', 'invoice.pdf');
const TERMS = draftAttachment('attachment-terms', 'terms.pdf');

function forwardDraft(): EmailDraft {
  return { ...toDraft(ALPHA), attachments: [INVOICE] };
}

test.describe('mail attachments', () => {
  test('shows an uploaded file and removes it by its name', async ({
    page,
  }) => {
    await stubMailbox(page);
    await openMail(page);

    await uploadFile(page, 'notes.pdf', 10);
    await removeButton(page, 'notes.pdf').click();

    await expect(removeButton(page, 'notes.pdf')).toHaveCount(0);
  });

  test('holds Send back while the files are over the limit', async ({
    page,
  }) => {
    await stubMailbox(page);
    await openMail(page);
    await expect(sendButton(page)).toBeEnabled();

    await uploadFile(page, 'huge.pdf', OVER_LIMIT_BYTES);

    await expect(limitError(page)).toHaveText(
      'The attachments are 26.0 MB in total. The limit is 25 MB.',
    );
    await expect(sendButton(page)).toBeDisabled();

    await removeButton(page, 'huge.pdf').click();

    await expect(limitError(page)).toHaveCount(0);
    await expect(sendButton(page)).toBeEnabled();
  });

  test('attaches several files from the media library', async ({ page }) => {
    await stubMailbox(page);
    await stubMediaLibrary(page, [OFFER, PLAN]);
    await openMail(page);
    await chooseAttachSource(page, 'From media library');
    const dialog = page.getByRole('dialog');
    await expect(
      dialog.getByRole('button', { name: 'Attach files' }),
    ).toBeDisabled();

    // One click on the row, outside the checkbox, has to toggle exactly once.
    await dialog
      .getByRole('listitem')
      .filter({ hasText: OFFER.filename })
      .click();
    await expect(
      dialog.getByRole('checkbox', { name: OFFER.filename }),
    ).toBeChecked();
    await dialog.getByRole('checkbox', { name: PLAN.filename }).press('Space');
    await dialog.getByRole('button', { name: 'Attach 2 files' }).click();

    await expect(removeButton(page, OFFER.filename)).toBeVisible();
    await expect(removeButton(page, PLAN.filename)).toBeVisible();
    await expect(dialog).toHaveCount(0);

    await chooseAttachSource(page, 'From media library');

    for (const { filename } of [OFFER, PLAN]) {
      const checkbox = dialog.getByRole('checkbox', { name: filename });
      await expect(checkbox).toBeChecked();
      await expect(checkbox).toBeDisabled();
    }
    await expect(
      dialog.getByRole('button', { name: 'Attach files' }),
    ).toBeDisabled();
  });

  test('says when the media library is empty', async ({ page }) => {
    await stubMailbox(page);
    await stubMediaLibrary(page, []);
    await openMail(page);

    await chooseAttachSource(page, 'From media library');

    await expect(
      page.getByText('No media in this workspace yet.'),
    ).toBeVisible();
  });

  test("offers a message's attachments for download by name", async ({
    page,
  }) => {
    const attachment: MailAttachmentMeta = {
      partId: '1',
      attachmentId: 'attachment-1',
      filename: 'invoice.pdf',
      mimeType: 'application/pdf',
      size: 2048,
      inline: false,
    };
    await stubMailbox(page, { attachments: [attachment] });
    await openMail(page);

    await expect(
      page.getByRole('button', { name: `Download ${attachment.filename}` }),
    ).toBeVisible();
  });

  test('asks before another thread is opened and keeps the file on Cancel', async ({
    page,
  }) => {
    await stubMailbox(page);
    await openMail(page);
    await uploadFile(page, 'notes.pdf', 10);
    await expect(removeButton(page, 'notes.pdf')).toBeVisible();

    await openOtherThread(page);
    await expect(leaveDialog(page)).toContainText(FILES_QUESTION);
    await expect(leaveDialog(page)).toContainText(
      'The attached file is not saved with the draft.',
    );
    await leaveDialog(page).getByRole('button', { name: 'Cancel' }).click();

    await expect(page).toHaveURL(new RegExp(`/mail/${ALPHA.threadId}$`));
    await expect(removeButton(page, 'notes.pdf')).toBeVisible();

    await openOtherThread(page);
    await leaveDialog(page)
      .getByRole('button', { name: 'Leave', exact: true })
      .click();

    await expectOtherThreadOpen(page);
  });

  test('counts uploaded and library files when leaving to another page', async ({
    page,
  }) => {
    await stubMailbox(page);
    await stubMediaLibrary(page, [OFFER]);
    await openMail(page);
    await uploadFile(page, 'notes.pdf', 10);
    await chooseAttachSource(page, 'From media library');
    const picker = page.getByRole('dialog');
    await picker.getByRole('checkbox', { name: OFFER.filename }).press('Space');
    await picker.getByRole('button', { name: 'Attach 1 file' }).click();
    await expect(removeButton(page, OFFER.filename)).toBeVisible();

    await page.getByRole('link', { name: 'Docs' }).click();
    await expect(leaveDialog(page)).toContainText(
      'The 2 attached files are not saved with the draft.',
    );
    await leaveDialog(page)
      .getByRole('button', { name: 'Leave', exact: true })
      .click();

    await expect(page).toHaveURL(/\/document$/);
  });

  test('makes the browser ask before the tab closes with a file', async ({
    page,
  }) => {
    await stubMailbox(page);
    await openMail(page);
    expect(await warnsBeforeClosing(page)).toBe(false);

    await uploadFile(page, 'notes.pdf', 10);
    await expect(removeButton(page, 'notes.pdf')).toBeVisible();
    expect(await warnsBeforeClosing(page)).toBe(true);

    await removeButton(page, 'notes.pdf').click();
    await expect(removeButton(page, 'notes.pdf')).toHaveCount(0);
    expect(await warnsBeforeClosing(page)).toBe(false);
  });

  test('does not ask for a forwarded attachment', async ({ page }) => {
    await stubMailbox(page, { drafts: [forwardDraft(), toDraft(BRAVO)] });
    await openMail(page);
    await expect(removeButton(page, 'invoice.pdf')).toBeVisible();
    expect(await warnsBeforeClosing(page)).toBe(false);

    await openOtherThread(page);

    await expectOtherThreadOpen(page);
  });

  test('sends without a removed attachment of the draft', async ({ page }) => {
    const mailbox = await stubMailbox(page, {
      drafts: [forwardDraft(), toDraft(BRAVO)],
    });
    const sends = await stubSend(page);
    await openMail(page);

    await removeButton(page, INVOICE.filename).click();
    await sendButton(page).click();

    await expect(page.getByText('Email sent')).toBeVisible();
    expect(sends).toHaveLength(1);
    expect(mailbox.patches.at(-1)?.body.removedAttachmentIds).toEqual([
      INVOICE.id,
    ]);
  });

  test('does not send when the attachments changed in the mailbox', async ({
    page,
  }) => {
    const mailbox = await stubMailbox(page, {
      drafts: [forwardDraft(), toDraft(BRAVO)],
    });
    const sends = await stubSend(page);
    await openMail(page);
    await expect(removeButton(page, INVOICE.filename)).toBeVisible();
    mailbox.changeAttachments(ALPHA.draftId, [TERMS]);

    await sendButton(page).click();

    await expect(
      page.getByText('Not sent: the attachments changed in the mailbox.'),
    ).toBeVisible();
    await expect(removeButton(page, TERMS.filename)).toBeVisible();
    await expect(removeButton(page, INVOICE.filename)).toHaveCount(0);
    expect(sends).toHaveLength(0);

    await sendButton(page).click();

    await expect(page.getByText('Email sent')).toBeVisible();
    expect(sends).toHaveLength(1);
  });

  test('does not ask after the draft is discarded', async ({ page }) => {
    await stubMailbox(page);
    await openMail(page);
    await uploadFile(page, 'notes.pdf', 10);
    await expect(removeButton(page, 'notes.pdf')).toBeVisible();
    await page.locator('form').getByRole('button', { name: 'Discard' }).click();
    await expect(removeButton(page, 'notes.pdf')).toHaveCount(0);

    await openOtherThread(page);

    await expectOtherThreadOpen(page);
  });

  test('does not ask after the draft is sent', async ({ page }) => {
    await stubMailbox(page);
    // The stub keeps the draft, so the composer stays with its file.
    await stubSend(page);
    await openMail(page);
    await uploadFile(page, 'notes.pdf', 10);
    await expect(removeButton(page, 'notes.pdf')).toBeVisible();
    await sendButton(page).click();
    await expect(page.getByText('Email sent')).toBeVisible();

    await openOtherThread(page);

    await expectOtherThreadOpen(page);
  });

  test('does not ask when only the query changes', async ({ page }) => {
    await stubMailbox(page);
    await openMail(page);
    await uploadFile(page, 'notes.pdf', 10);
    await expect(removeButton(page, 'notes.pdf')).toBeVisible();

    const filtered = page.waitForRequest((request) =>
      request.url().includes('unreadOnly=true'),
    );
    await page.evaluate((path) => {
      history.pushState(history.state, '', path);
      dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
    }, `/mail/${ALPHA.threadId}?unread=1`);
    await filtered;

    await expect(leaveDialog(page)).toHaveCount(0);
    await expect(removeButton(page, 'notes.pdf')).toBeVisible();
  });

  test('asks only about the text when it cannot be saved either', async ({
    page,
  }) => {
    await stubMailbox(page);
    await openMail(page);
    await uploadFile(page, 'notes.pdf', 10);
    await expect(removeButton(page, 'notes.pdf')).toBeVisible();
    await page.getByPlaceholder('Subject').fill('x'.repeat(1001));

    await openOtherThread(page);
    await expect(leaveDialog(page)).toContainText(TEXT_QUESTION);
    await expect(page.getByText(FILES_QUESTION)).toHaveCount(0);
    await leaveDialog(page)
      .getByRole('button', { name: 'Leave', exact: true })
      .click();

    await expectOtherThreadOpen(page);
  });
});
