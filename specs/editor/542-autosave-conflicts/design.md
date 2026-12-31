---
type: design
---

# Autosave conflicts: design

> Belongs to [prd.md](./prd.md), issue #542. Builds on the [autosave design](../540-autosave/design.md).

## Schema

Four `integer not null default 1` columns, through `db:generate`. A constant default needs no table
rewrite and no backfill.

| Table          | Columns                                |
| -------------- | -------------------------------------- |
| `documents`    | `content_version`                      |
| `tasks`        | `title_version`, `description_version` |
| `social_posts` | `content_version`                      |

A version goes up by one only when its text really changes. Saving an identical text keeps it.

## Repositories (`@repo/database`)

Each text has one write function today, so the counter lives there and no caller can forget it:
`updateDocument`, `updateTask`, `updateSocialPostContent`.

- Each takes an optional expected version per text: `expectedContentVersion`,
  `expectedTitleVersion`, `expectedDescriptionVersion`.
- The check and the write are atomic: all three lock the row, compare and then update, as
  `updateTask` does today. A conditional `UPDATE` lost: when the texts turn out equal, the other
  sent fields still have to be written.
- On a mismatch the stored text is compared with the sent one. Equal counts as written (US-1.4).
  Otherwise the result is a conflict with the stored text and its version.
- Results are discriminated unions: `DocumentWriteResult`, `SocialPostWriteResult` and
  `TaskUpdateResult`, each with a `conflict` status. `TaskWriteResult` stays as it is, because
  moving a task can't conflict.
- The two rules (is a save outdated, what is the next version) are pure functions in
  `text-version.ts`.
- `run-active` wins over a conflict. A PATCH with one conflicting text writes nothing.

## API

- A PATCH response carries the text and version of its own write, not of a later read. Otherwise a
  save landing in between would hand the client a version of a text it never saw.
- Responses with a text also carry its version: `contentVersion`, `titleVersion`,
  `descriptionVersion`. List responses without the text don't.
- The three PATCH bodies accept the optional `expected...Version` fields. One sent without its text
  is a `422`.
- A conflict answers `409` with the new problem type `edit-conflict` and one extension member:

```json
{
  "type": "https://docs.ragna.io/errors/edit-conflict",
  "title": "Text was changed elsewhere",
  "status": 409,
  "current": { "field": "content", "text": "...", "version": 7 }
}
```

`current` also has `isReplaceable`. It is false for a social post that is no longer a draft: a save
with a version then answers `edit-conflict` too, not today's `404` (US-2.7). Without a version the
`404` stays.

A task with an active run answers `task-run-active`, as today (US-2.6).

`409` with a body field instead of `If-Match` and `412`: a task has two versioned texts in one
resource, and the other conflicts in this API already use `409` problem types.

## Agent tool

`editDocument` passes the version it read. On a conflict it applies the edit to the current text
and tries again, three attempts in total. After that it returns a tool failure `conflict` that asks
the model to read the document again. The length check runs on every attempt.

## Web

**The version belongs to the editor's text, not to the query cache.** The task page polls during a
run. If a save took its version from the cache, it would pair old text with a new version and
overwrite the change. Each autosave therefore keeps its own base version: set when the editor is
seeded, replaced by each successful save.

`autosave-queue.ts` stays unaware of HTTP:

- `AutosaveStatus` gains `conflict`. It ranks above `failed`. Nothing is sent in this state, also
  not by further edits, the timers or `saveNow()`. `saveNow()` resolves false.
- `versioned-autosave.ts`, a layer on top of `KeyedAutosave` holds the base version, recognises
  `edit-conflict` and offers `loadCurrent()` and `keepMine()`. Forms use it through
  `useVersionedAutosave`. Forms without a version keep `useAutosave`.
- `keepMine()` sends the text with the version from the conflict, so a second change elsewhere
  conflicts again (US-2.4).
- The handover to a reopened form carries the base version and the conflict with the text
  (US-3.3). After the user left, a conflict shows the message with "Open" instead of "Retry".
- A successful save writes the new version into the detail cache next to the text. Without it, a
  reopen within the stale time would conflict with the user's own save (US-3.4).

**Conflict state.** One
shared alert component serves all forms, with the title as a prop.

- A warning alert at the text it is about, sticky while scrolling, with "Load the new version" and
  "Keep mine". Only loading asks for confirmation, because typed text can't be brought back.
- A task shows one alert per text. The title and the description are decided separately.
- `StatusSaveButton` gains `conflict`. A click moves the focus to the first alert and never sends the
  conflicting text. On a task it still retries the other text if that one failed.
- No toast while the page is open. After leaving, one warning toast per item with "Open". It selects
  the item's workspace before it navigates. Closing it drops the edits.
- While a run is active, "Keep mine" is disabled and the alert says it is possible once the agent has
  finished. When the run ends, the standard copy returns.
- When `isReplaceable` is false, the alert has its own copy and only "Load the new version". The
  user's text stays selectable, so they can copy it.
- Publishing a post is disabled during a conflict.
- Copy: "This document was changed elsewhere" (post, title and description likewise). "Your latest
  edits aren't saved. "Keep mine" replaces the new version with your text."

**Newer text (US-4).** The three detail queries refetch when the tab gets focus. When fresh data has
a higher version and the form has no unsaved edits, the editor takes text and version together. The
update must not count as an edit.

`useUpdateSocialPost` refetches on every save today. It keeps doing so; the base version makes it safe.

## Rollout

- An old tab against a new API sends no version and works as before.
- A new web build against an old API during a rolling update gets no version in responses and
  sends none.

## Extension points

- Axis: the autosaved text. Contract: `expected...Version` in, `edit-conflict` out,
  `useVersionedAutosave` in the web.
- Known variants: document content, task title, task description, social post content. Next:
  workflows, email drafts and category descriptions (#723).
- Adding one: a version column, the check in its write function, the response field, the versioned
  autosave in its form, tests.
- Fakes: API tests run against the real database. The Vitest tests pass a fake `save`.
- Not abstracted: no generic versioned-update helper in `@repo/database`. The three write functions
  differ in their other fields and rules. They share only `text-version.ts`.
