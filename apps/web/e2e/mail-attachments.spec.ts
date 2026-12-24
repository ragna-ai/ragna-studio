import { expect, type Page } from '@playwright/test';
import type { MailAttachmentMeta } from '@repo/mail/provider';
import type { MediaListItem } from '../app/features/email/types';
import { ALPHA, stubMailbox } from './autosave/email-stub';
import { test } from './fixtures';

const OVER_LIMIT_BYTES = 26 * 1024 * 1024;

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
});
