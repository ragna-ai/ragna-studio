# Email drafts: keep the attachments of the mailbox draft (PRD)

> **Status: implemented** (2026-12-29, PR #722). Issue #716, includes #417. Extends [email drafts](../drafts-change-request.md).

Spec format: [v2](../../README.md#spec-formats)

A draft written in Gmail or Outlook loses its attachments when the user edits or sends it in
RAGNA Studio. There is no warning, and the files also disappear from the draft in the mailbox. If the
draft held the only copy, they are gone.

This PRD changes what a save does. Today it replaces the whole mailbox draft. From now on it keeps
every attachment on it, except those the user removed.

## Problem

Read in the code, not reproduced.

- The sync imports a draft without its attachments, so the composer shows none.
- Every save replaces the attachments on the mailbox draft with the list RAGNA Studio knows.
- For Outlook, a save deletes all attachments and uploads them again. A failed upload leaves the draft
  incomplete (#417). Attached emails and links to cloud files can't be uploaded again at all.
- Stored attachment ids go stale: Gmail can hand out new ones on every read.

## Goals

- No save or send in RAGNA Studio loses an attachment the user didn't remove.
- The composer shows the attachments that the recipients will get.
- **Success signal:** a draft with files from Gmail and one from Outlook, each edited and sent in
  RAGNA Studio, arrive complete.

## Non-goals

- **Formatting of imported drafts.** RAGNA Studio imports a draft's text, not its HTML. An inline
  image is kept, but can show up as a normal attachment after an edit.
- **Merging text edits** made in the mailbox and in RAGNA Studio at the same time (#542).
- **Saving uploaded and library files with the draft.** They are still added on send only.
- **Downloading a draft's attachments** from the composer.

## User stories

Roles: user (with a connected mailbox).

A **mailbox draft** is the draft in Gmail or Outlook that an email draft is written to.

### US-1 See the attachments of a draft (P1)

As a user, I want to see the attachments of a draft I started in Gmail or Outlook, so that I know
what I am about to send.

- **US-1.1** Given a mailbox draft with attachments, when it is synced for the first time, then the
  composer lists each one with its name and size.
- **US-1.2** Given a synced draft, when the user adds or removes an attachment in Gmail or Outlook and
  the draft is synced again, then the composer lists the new set.
- **US-1.3** Given a draft that was imported before this change, when the next sync runs, then the
  composer lists its attachments.
- **US-1.4** Given an attachment the user removed in RAGNA Studio that is still on the mailbox draft,
  when a sync runs before the next write to the mailbox, then the attachment doesn't come back.

### US-2 Edit without losing attachments (P1)

As a user, I want to edit such a draft in RAGNA Studio, so that I can finish it there without losing
its files.

- **US-2.1** Given a mailbox draft with attachments, when the user edits only the text, then the
  mailbox draft has the new text and all its attachments, with unchanged content.
- **US-2.2** Given a draft with two attachments, when the user removes one, then only that one is gone
  from the mailbox draft.
- **US-2.3** Given an attachment on the mailbox draft that RAGNA Studio doesn't know yet, when the
  user saves, then it stays on the mailbox draft and the composer lists it.
- **US-2.4** Given an attachment that can't be copied into the new version of the draft, when the
  user saves, then the mailbox draft stays as it was, and the edits are kept in RAGNA Studio.
- **US-2.5** Given a forward with attachments of the original message, when it is saved several times,
  then the mailbox draft holds each of them once.

### US-3 Send with all attachments (P1)

As a user, I want to send such a draft from RAGNA Studio, so that the recipients get every file.

- **US-3.1** Given a mailbox draft with attachments, when the user sends it, then the recipients get
  all of them, plus the files added in the composer.
- **US-3.2** Given the save before sending shows a different set of attachments than the composer,
  when the user sends, then nothing is sent, the composer shows the current set and asks the user to
  check it. Sending again works.
- **US-3.3** Given an attachment that can't be copied, when the user sends, then nothing is sent and
  the user sees an error.
- **US-3.4** Given a send that failed after files were added, when the user sends again, then the
  recipients get each file once.

### US-4 Outlook drafts keep unchanged files (P1)

As a user with an Outlook mailbox, I want a save to touch only what I changed, so that a failed
upload can't damage my draft.

- **US-4.1** Given an Outlook draft with two attachments, when one is removed and the draft is saved,
  then only that one is deleted and nothing is uploaded.
- **US-4.2** Given an upload that fails, when the draft is saved, then all attachments that were on
  the mailbox draft are still there.
- **US-4.3** Given an Outlook draft with an attached email or a link to a cloud file, when the user
  edits the text, then both are still on the draft.

## Testing

The contract suites run every shared criterion for Gmail and Outlook against the faked vendor HTTP.

| Criterion                      | Level             | Folder                          |
| ------------------------------ | ----------------- | ------------------------------- |
| US-1.1, US-1.2, US-1.3, US-1.4 | worker (contract) | `apps/worker/test/email/`       |
| US-2.1 to US-2.5               | API (contract)    | `apps/api/test/email/contract/` |
| US-3.1, US-3.3, US-3.4         | API (contract)    | `apps/api/test/email/contract/` |
| US-3.2                         | e2e (Playwright)  | `apps/web/e2e/`                 |
| US-4.1, US-4.2, US-4.3         | API (Outlook)     | `apps/api/test/email/contract/` |

Before merge, the maintainer checks the success signal once with a real Gmail and Outlook mailbox.

## Standards checklist

- **Deletion:** n/a. No new resource. A removed attachment is deleted from the mailbox draft only.
- **Retention:** n/a. Only names, types and sizes are stored, no file content.
- **Erasure:** unchanged. The data lives on the email draft and is deleted with the account.
- **Docs:** `email/read-and-write`: attachments of drafts from the mailbox. It also says that drafts
  live in RAGNA only and don't appear in Gmail or Outlook. That is wrong and gets corrected.

## Decisions

**The mailbox draft is the source of truth for its attachments.** RAGNA Studio sends what to add and
what to remove, never a full list. A full list deletes whatever it doesn't know: files from old
imports, or files added in Gmail a minute ago. The alternative, comparing two full lists, is smaller
but can't tell "removed by the user" from "never seen".

**No copies in our storage.** Copies would make sends independent of the vendor, but RAGNA Studio
would then hold private files it doesn't hold today, with storage cost and deletion duties.
