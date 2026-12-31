# Autosave conflicts: no silent overwrites between users, tabs and agents (PRD)

> **Status: implemented** (2026-12-29, PR #724). Issue #542. Extends #540. Follow-up: #723.

Spec format: [v2](../../README.md#spec-formats)

Autosave writes whatever the editor holds. When an agent or a second tab changed the same text in
the meantime, that change is gone and nobody is told.

This PRD makes a save fail when the text changed since the editor loaded it. The user then decides
which text stays. It covers the three places agents write to: documents, tasks and social posts.

## Problem

Read in the code, not reported by a user.

- An open editor never shows a change made elsewhere. The next edit saves the old text over it.
- The `editDocument` agent tool reads a document, edits it and writes it back. A user's save in
  between is lost the same way.
- A task with an active run is locked for everyone. Tasks are still exposed to agents in a chat,
  to runs that work on another task, and to second tabs.
- Research: [autosave review](../reference/autosave-review-2026-12-05.md), finding 3.

## Goals

- No autosave replaces a text its user has never seen.
- Unrelated changes never cause a conflict.
- **Success signal:** with a document open in two tabs, both edited, neither text disappears
  without a choice by the user.

## Non-goals

- **Workflows, email drafts and email category descriptions.** No agent tool edits them: #723.
- **Agent tools that replace a whole text** (`updateTask` description, revising a social post). They
  still overwrite a newer saved text. A user with the text open sees the conflict on the next edit.
- Automatic merging, a side-by-side comparison, real-time co-editing.
- Document titles and folders, task properties: they save on a deliberate action.

## User stories

Roles: user (any signed-in person who edits content), agent.

"Changed elsewhere" means saved by an agent, another user, or another tab or device.

### US-1 Conflicting saves are stopped (P1)

As a user, I want a save to stop when the text changed elsewhere, so that I never overwrite work I
haven't seen.

- **US-1.1** Given a text changed elsewhere after the user opened it, when their edits are saved,
  then the save is rejected and the stored text stays as it was.
- **US-1.2** Given a task open in the editor, when its status, priority, labels or due date change,
  then saving the description still works. The same holds for renaming or moving a document.
- **US-1.3** Given a user who edits title and description of a task, when both are saved, then
  neither save conflicts with the other.
- **US-1.4** Given a save that was stored but whose answer was lost, when it is sent again, then it
  succeeds.
- **US-1.5** Given an API client that sends no version, when it saves, then the save works as before.

### US-2 The user decides (P1)

As a user, I want to choose between my text and the newer one, so that nothing is lost without my
decision.

- **US-2.1** Given a rejected save, then the page names the text that was changed elsewhere, the
  user can keep typing, and nothing is sent until they choose.
- **US-2.2** Given a conflict, when the user loads the new version and confirms that their edits are
  lost, then the editor shows it and later edits save normally.
- **US-2.3** Given a conflict, when the user keeps their text, then it is saved over the newer one.
- **US-2.4** Given a conflict, when the text changes elsewhere again before the user keeps theirs,
  then they are asked again.
- **US-2.5** Given a social post with a conflict, then it can't be published until the conflict is
  resolved.
- **US-2.6** Given a conflict on a task, when an agent run is active, then the user can't keep their
  text until the run ends.
- **US-2.7** Given a social post that was published elsewhere, when the user's edits are saved, then
  they can only load the published version.

### US-3 Leaving with a conflict (P1)

As a user, I want a conflict handled when I leave the page, so that my edits aren't dropped silently.

- **US-3.1** Given an open conflict, when the user opens another page, then they are asked to
  confirm leaving, as after a failed save.
- **US-3.2** Given a save that conflicts after the user left, then a message names the item and
  offers to open it, not to retry.
- **US-3.3** Given that message, when the user opens the item, then their text and the conflict are
  shown, also when they switched to another workspace meanwhile.
- **US-3.4** Given a user whose edits were saved, when they open the same item again, then the next
  edit doesn't conflict with their own save.

### US-4 Newer text appears by itself (P2)

As a user who has changed nothing, I want to see the newest text, so that I don't start editing an
old one.

- **US-4.1** Given an open text without unsaved edits, when the user returns to the browser tab and
  the text was changed elsewhere, then the editor shows the newer text without asking.
- **US-4.2** Given an open text with unsaved edits, when newer text arrives, then the editor keeps
  the user's edits.

### US-5 Agents don't overwrite users (P1)

As a user, I want an agent's edit applied to my latest saved text, so that the agent doesn't undo my
work.

- **US-5.1** Given a user's save while an agent edits the same document, when the agent's edit is
  written, then the document contains both.
- **US-5.2** Given a user's save that removed the passage the agent wants to replace, then the agent
  is told the text wasn't found and the document is unchanged.

## Testing

| Criterion                | Level            | Folder                                             |
| ------------------------ | ---------------- | -------------------------------------------------- |
| US-1.1 to US-1.5, US-2.7 | API              | `apps/api/test/document/`, `task/`, `social-post/` |
| US-2.1 to US-2.4         | unit (Vitest)    | `apps/web/test/`                                   |
| US-2.1 to US-2.3         | e2e (Playwright) | `apps/web/e2e/autosave/`, one test per form        |
| US-2.5 to US-3.4         | e2e (Playwright) | `apps/web/e2e/autosave/`                           |
| US-4.1, US-4.2           | e2e (Playwright) | `apps/web/e2e/autosave/`                           |
| US-5.1, US-5.2           | API              | `apps/api/test/document/`                          |

## Standards checklist

- **Deletion:** n/a, three counters on existing tables and no new records.
- **Retention:** n/a.
- **Erasure:** n/a, a counter is no personal data.
- **Docs:** "Saving" in `content/documents.mdx`, the notes for tasks and social posts, and a new
  page under `errors/`.

## Decisions

**One version per text, not per row.** A row version is simpler, but moving a task or changing its
priority would then block a description save, and title and description would block each other.

**A counter, not a hash of the text.** A hash needs no migration, but every save would hash the
whole stored text. A counter is the usual form of optimistic locking and easy to read in a bug report.

**Ask, don't merge.** Merging Markdown can produce wrong text without anyone noticing.

**"Keep mine" replaces the other text for good.** These texts have no version history. Accepted,
because the user chooses it knowingly. A version history would be its own feature.

**The version is optional in the API.** Requiring it would break API clients and tabs that are open
during an upgrade. The price: a client that leaves it out can still overwrite.

## Design

See [design.md](./design.md).
