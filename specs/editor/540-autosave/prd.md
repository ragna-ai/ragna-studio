# Autosave: one shared behaviour for every edit form (PRD)

> **Status: implemented** (2026-12-05, PR #541). Issue #540. Follow-up: #542.

Spec format: [v2](../../README.md#spec-formats)

Typing in a document sends a save request about every second. On a weak connection, requests
overlap, an older save can overwrite newer content, and every failed attempt shows its own error
toast. Seven places in the web app autosave, each built differently, and they share these flaws.

This PRD gives all seven one autosave behaviour: fewer requests, saves that can't overtake each
other, retries on a flaky connection, and no lost edits when the user leaves the page.

Research, sources and the review of the first proposal:
[autosave review](../reference/autosave-review-2026-12-05.md).

## Problem

- A user typing with short pauses sends a save after every pause of 1 s. Nothing caps how many
  requests are open at once, so on a slow connection they pile up and can finish out of order.
- Each failed save shows its own error toast. A short outage produces a burst of them, which
  first looked like a rate limit.
- Document autosave also reloads the folder list after every save.
- The email category description shares one timer across all categories. An edit to one
  category is dropped when another is edited within 600 ms.
- Leaving the page flushes on unmount at best, never warns, and the tab close loses the edits
  of the last second.

## Goals

- A user never loses an edit because of timing, a short outage or leaving the page.
- Each autosave sends at most one request at a time, and none while the user keeps typing,
  except the periodic save.
- **Success signal:** typing for a minute without pauses sends about 6 saves, not about 60.

## Non-goals

- **Edits from other writers.** An agent (or a second tab) can change a document or task that
  is open in an editor. The next autosave still overwrites that change. Version checks on save
  need API and database work: #542.
- Real-time co-editing (several cursors in one document).
- Offline drafts stored in the browser across reloads.
- Server-side rate limits (#175).

## User stories

Roles: user (any signed-in person who edits content).

### US-1 Fewer, ordered saves (P1)

As a user, I want my edits saved shortly after I pause and regularly while I keep typing, so
that my work is stored without flooding the API.

- **US-1.1** Given a user editing a document, when they pause typing for 2 s, then the edits are
  saved and the status shows "Saved".
- **US-1.2** Given a user typing without a pause, when 10 s have passed since the first unsaved
  edit, then the edits are saved without waiting for a pause.
- **US-1.3** Given a save that is still running, when the user makes more edits, then no second
  save starts until the first finishes, and the next one sends only the newest content.
- **US-1.4** Given a slow save followed by newer edits, when all saves have finished, then the
  stored content is the newest edit and reloading the page shows it.
- **US-1.5** Given a save that finished while newer edits wait, then the status still shows
  "Saving", not "Saved".

### US-2 Flaky connection (P1)

As a user on an unreliable connection, I want failed saves retried and one clear failure
signal, so that a short outage costs me neither edits nor a stream of errors.

- **US-2.1** Given a save that fails because the connection dropped, when the connection returns
  within about 30 s, then the edits are saved without any action by the user.
- **US-2.2** Given saves that keep failing, when the retries run out, then the status shows
  "Failed" and the user sees one error message.
- **US-2.3** Given a save the API rejects as invalid, then it is not retried and the status
  shows "Failed".
- **US-2.4** Given the status "Failed", when the user selects the save status, then the edits
  are saved again.
- **US-2.5** Given a save answered with "too many requests" and a wait time, then the next
  attempt waits at least that long.

### US-3 Leaving the page (P1)

As a user, I want pending edits saved when I leave, so that switching pages or tabs right
after typing never loses my last edits.

- **US-3.1** Given unsaved edits, when the user opens another page in the app, then the edits
  are saved and the navigation is not delayed.
- **US-3.2** Given the latest save failed, when the user opens another page, then they are asked
  to confirm leaving, and choosing to stay keeps the edits in the editor.
- **US-3.3** Given unsaved edits, when the user closes or reloads the tab, then the browser asks
  to confirm leaving.
- **US-3.4** Given unsaved edits, when the user switches to another browser tab or window, then
  the edits are saved.
- **US-3.5** Given a user who left a document while its save was running, when they open it
  again, then they see their latest edits. If that save failed, US-3.10 applies.
- **US-3.6** Given a failed save and a user who chose to leave anyway, when they open the
  document, task or email draft again, then they see the last saved text.
- **US-3.7** Given a save that fails after the user left, then the error message names the item,
  offers a retry that sends the text as it was when they left, and stays until the user acts on it.
- **US-3.8** Given that message, when the retry succeeds, then the message closes and closing
  the tab no longer asks. When the retry fails, then the message is shown again.
- **US-3.9** Given that message, when the user closes it, then the text is given up: closing the
  tab no longer asks and the next visit shows the last saved text.
- **US-3.10** Given that message, when the user opens the item again, then the form shows the
  unsaved text as not saved and the message closes. Leaving asks (US-3.2) and closing the tab
  warns. Nothing is sent until the user retries or edits.
- **US-3.11** Given text taken over like that, when the user leaves the form without a navigation
  and without touching it, then the message is shown again.
- **US-3.12** Given that message, when a form that was already open saves newer text of the same
  record and field, then the message closes and the older text is never sent afterwards.
- **US-3.13** Given unsaved text, when the user signs out, then the text and its messages are
  dropped. An expired session keeps them.

### US-4 The same behaviour everywhere (P1)

As a user, I want every form that saves on its own to behave the same, so that I can trust
the save status wherever I edit.

- **US-4.1** Rule: US-1 to US-3 hold for document content, task title, task description,
  workflow steps, workflow settings, email drafts and email category descriptions.
- **US-4.2** Given two email category descriptions, when both are edited within 2 s, then both
  are saved.
- **US-4.3** Given an email draft with unsaved edits, when the user sends it, then the email
  contains the latest edits.
- **US-4.4** Given a workflow with a change the API would reject, then nothing is sent and the
  status shows that the change can't be saved.

### US-5 Deleting, switching and blocked edits (P1)

As a user, I want pending edits handled correctly when the item goes away, the workspace
changes or the edits can't be saved, so that I never see false errors or lose edits silently.

- **US-5.1** Given unsaved edits in a document, task or email draft, when the user deletes it
  (or sends or discards the draft), then no save is sent and no error is shown.
- **US-5.2** Given a save still pending, when the user switches to another workspace, then the
  edits are saved to the item in the original workspace.
- **US-5.3** Given a workflow with a change the API would reject, when the user opens another
  page, then they are asked to confirm leaving.

## Testing

The timing, ordering, status and retry rules run as Vitest unit tests with fake timers and a
fake save. Navigation, network failures and the forms themselves need the browser and run in
Playwright with a controlled clock and intercepted save requests.

| Criterion                      | Level            | Folder                                            |
| ------------------------------ | ---------------- | ------------------------------------------------- |
| US-1.1, US-1.2, US-1.3, US-1.5 | unit (Vitest)    | `apps/web/test/`                                  |
| US-1.4                         | e2e (Playwright) | `apps/web/e2e/autosave/`                          |
| US-2.2, US-2.3, US-2.5         | unit (Vitest)    | `apps/web/test/`                                  |
| US-2.1, US-2.4                 | e2e (Playwright) | `apps/web/e2e/autosave/`                          |
| US-3.1 to US-3.6               | e2e (Playwright) | `apps/web/e2e/autosave/`                          |
| US-3.7 to US-3.13              | unit and e2e     | `apps/web/test/`, `apps/web/e2e/autosave/`        |
| US-4.1                         | e2e (Playwright) | `apps/web/e2e/autosave/`, one smoke test per form |
| US-4.2 to US-4.4               | e2e (Playwright) | `apps/web/e2e/autosave/`                          |
| US-5.1 to US-5.3               | e2e (Playwright) | `apps/web/e2e/autosave/`                          |

## Standards checklist

- **Deletion:** n/a, no new data.
- **Retention:** n/a.
- **Erasure:** n/a.
- **Docs:** `apps/docs/src/content/docs/content/documents.mdx` and `tasks.mdx` get a short
  "Saving" note: edits save automatically, what "Failed" means, the leave warning.

## Decisions

**Our own merging of pending saves, not TanStack Query `scope` or TanStack DB.** `scope` runs
saves one after another but still sends every queued one, stale content included. TanStack DB
paced mutations merge saves, but bring a collection model the app doesn't use. A small shared
composable keeps one save in flight and one pending snapshot. Retries still come from TanStack
Query mutation options.

**Leaving never waits for a running save.** The save request outlives the page change, so
waiting only makes the app feel frozen on a slow connection. The user is asked to confirm only
when the latest save failed (US-3.2). The lost alternative: block navigation until saved.

**Last write still wins.** Version checks would catch agent edits, but need a schema and API
change on every autosaved resource. This PRD keeps the client contract ready for a conflict
answer and leaves the check to #542.

**Vitest for web unit tests.** `apps/web` had only Playwright, which is too slow and coarse for
timer and ordering rules. Vitest reads the Vite config and `~` aliases and is the Vue
ecosystem's runner. The packages' `bun test` lost because it doesn't load the Vite config.
`@nuxt/test-utils` and a DOM environment are left out: the tested logic is plain TypeScript.

## Design

See [design.md](./design.md).
