# Email drafts: keep the attachments of the mailbox draft (design)

Design for [prd.md](./prd.md). Reference doc, not a PRD: no `Status:` line.

## Mail contract (`packages/mail/src/provider/mail-provider.ts`)

`updateDraft` keeps every attachment on the draft, unless told otherwise:

```ts
interface UpdateMailDraftInput extends SendMailInput {
  /** Only the new ones (from SendMailInput): added next to what is already on the draft. */
  attachments?: MailAttachmentInput[];
  /** Attachments to delete. One that is already gone is skipped. */
  removeAttachments?: MailAttachmentMeta[];
}
```

- It returns the draft as it is after the write, as today. Callers take the attachment list from there.
- It adds everything or throws. When it throws, all attachments that were on the draft are still there.
- `getDraftAttachment` is deleted: its only caller was the replace path.

An attachment to remove is matched by id first (stable for Outlook), then by part id, name, type and
size together (Gmail).

**Outlook** (`graph.provider.ts`): patch the message, add the new attachments, then delete the removed
ones. Kept ones cause no request. If an add fails, delete what this call added, then throw. The POST
that adds a file is no longer marked as repeatable: a repeat would leave a duplicate.

**Gmail** (`gmail.provider.ts`): a draft can only be replaced as a whole, in one `PUT`. Read the
current draft, load the content of every kept attachment, build the new message, then write. Any part
that can't be loaded throws before the write.

- The part walk skips parts without a filename today. Attached emails and unnamed inline images must
  count as attachments, with a fallback name.
- Small parts can carry their content in `body.data` and have no attachment id.

## Data (`email_drafts`)

| Column                  | Change                                                                                                                                          |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `attachments`           | Each entry gets our own `id`. `providerMessageId` set = not on the mailbox draft yet, copy it from that message. `null` = on the mailbox draft. |
| `removed_attachments`   | New, jsonb, default `[]`. Removed by the user, not yet written to the mailbox.                                                                  |
| `attachments_synced_at` | New, nullable. `null` = the list was never read from the mailbox draft.                                                                         |

The generated migration adds the columns and gives existing entries an `id`. No backfill script: the
next sync fills the lists, because it reads every draft whose `attachments_synced_at` is `null`.

One shared function in `@repo/mail` merges a mailbox draft into the stored state, for the sync and
for write-backs: attachments on the mailbox draft, minus removed ones, plus entries not written yet.

## Sync (`apps/worker/src/mail/email-sync.service.ts`)

- `createReconciledDraft` and `refreshReconciledDraft` store the merged list.
- A draft with `attachments_synced_at = null` gets only its attachment list refreshed when the mailbox
  isn't newer. Its text stays as it is.

## API (`apps/api/src/services/email.service.ts`)

- `PATCH /email/draft/:draftId` takes `removedAttachmentIds: string[]` (our ids). The client no longer
  sends vendor ids. `attachments` is still accepted and ignored for one release, so tabs that are open
  during an upgrade can save their text.
- The response entries carry `id` instead of the vendor ids.
- A write-back sends the entries not written yet and the removed ones. Then it stores the returned
  list, clears `removed_attachments` and sets `attachments_synced_at`.
- A draft that was never synced is read from the mailbox before its first write-back. Entries already
  on the mailbox draft (same name and type) are not added again. This covers forwards from before the
  upgrade.
- The 25 MB limit counts kept attachments by their size.
- Send: write back with the uploaded and library files added, then send. If sending fails, remove the
  files this attempt added. If the draft no longer exists, there is nothing to remove.
- As today, saves while typing don't write back a draft with attachments. Sending does, and so does
  leaving the draft while edits are still unsaved. If the last edit was already saved, the mailbox copy
  stays as it was until the next such save or the send.

## Web (`apps/web/app/features/email`)

- The composer sends removed ids instead of the list, and takes the list from the save response.
- `handleSend`: when the list after the save differs from the one shown, stop, show the new list and a
  message.

## To verify during the build

- Outlook's `createReply` may copy inline images of the original. A save removed them until now. They
  would be kept and listed. Check with the real API and decide whether to hide inline images in the list.
- Whether Gmail returns the same part ids after a `PUT`. The fallback match covers it if not.

## Tests

Extend the contract suites in `apps/api/test/email/support/mail-contract.ts` and
`apps/worker/test/support/mail-sync-contract.ts`. The faked vendor must hold draft attachments as
state, so that tests read back what is on the mailbox draft instead of counting calls.
