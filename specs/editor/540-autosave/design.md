# Autosave: design

> Belongs to [prd.md](./prd.md), issue #540. Web only: no API, schema or package changes.

## Shape

Three files in `apps/web/app/composables/autosave/`. Each form keeps its own mutation and
passes a save function in. The folder is outside Nuxt's auto-import scan on purpose: callers
import `useAutosave` explicitly, and the queue's low-level exports stay out of the global names.

- `autosave-queue.ts`: plain TypeScript with explicit `vue` imports, no Nuxt or component
  context. `createAutosaveQueue(options)` owns the timers, the single save in flight, the
  status and the failure callback. The same file exports the retry rules
  (`isRetryableSaveError`, `autosaveRetryDelay`), `autosaveMutationOptions` and the pending
  registry (below). Unit-tested with Vitest.
- `useAutosave.ts`: the composable forms call. It creates the queue and adds what needs a
  component: route leave, `visibilitychange`, cleanup on unmount. Covered by e2e.
- `useAutosaveSettled.ts`: holds a detail page's editor back until no save of that resource is
  running (US-3.5).

```ts
export type AutosaveStatus = 'saved' | 'saving' | 'failed' | 'blocked';

export interface AutosaveOptions<T> {
  /** Called only when a save starts, so the editor serialises once per save, not per keystroke. */
  getValue: () => T;
  /** `isFlush` is true for `saveNow()` (leave, send, status button), false for timer saves. */
  save: (value: T, context: AutosaveSaveContext) => Promise<unknown>;
  /** Skips a save whose value equals the last saved one. Default `===`. */
  isEqual?: (a: T, b: T) => boolean;
  /** False keeps the edits unsent and the status `blocked` (workflow validation). */
  canSave?: MaybeRefOrGetter<boolean>;
  delayMs?: number; // default 2000
  maxWaitMs?: number; // default 10000
}

export interface AutosaveSaveContext {
  isFlush: boolean;
}

export interface Autosave {
  status: ComputedRef<AutosaveStatus>;
  hasUnsavedChanges: ComputedRef<boolean>;
  /** The form calls this on every edit. */
  markChanged: () => void;
  /**
   * Saves now, skipping the timers. Resolves once the content as of this call is saved
   * (after a save in flight and its follow-up), false when it could not be saved.
   */
  saveNow: () => Promise<boolean>;
  /** Drops pending edits and stops the queue without saving (delete, sent, discarded). */
  discard: () => void;
}
```

`markChanged()` plus a lazy `getValue` replaces a deep watcher: serialising a rich-text editor
on every keystroke is the expensive part (US-1.3).

## Save loop

State: `isDirty`, `inFlight: Promise | null`, `hasFailed`, `isDiscarded`, `lastSavedValue`,
`flushRequested`, a debounce timer and a max-wait timer started by the first unsaved edit.

1. `markChanged()` sets `isDirty`, clears `hasFailed`, restarts the debounce timer and starts
   the max-wait timer if none runs (US-1.1, US-1.2).
2. A timer fires, or `saveNow()` is called: if a save is in flight, do nothing (`saveNow()`
   sets `flushRequested`) (US-1.3). Otherwise clear both timers, clear `isDirty`, read
   `getValue()`. If it equals `lastSavedValue`, stop: status `saved`. Else call `save(value)`.
3. On success: store `lastSavedValue`. If `isDirty` is set again, the running timers decide
   when the next save starts, so a slow connection never turns into back-to-back saves. Only
   `flushRequested` starts it at once. Status is `saved` only when nothing is dirty and
   nothing is in flight (US-1.5).
4. On failure after retries: set `isDirty` again and `hasFailed`, and call `onFailed` once
   (US-2.2). No new save until the next edit or `saveNow()` (US-2.4).
5. `discard()` clears the timers and `isDirty`, sets `isDiscarded` and drops a pending
   follow-up. A save already in flight finishes; nothing starts after it (US-5.1).

The failure toast is the queue's `onFailed` callback, bound to `t` and `toast` when the
composable creates the queue. It still fires after the component unmounted, so a save that
fails after the user left is reported.

Status, in order: `blocked` when `canSave` is false and edits wait; `failed` when `hasFailed`;
`saving` when dirty, a timer runs or a save is in flight; else `saved`.

## Retries

Retries live in the mutation, so TanStack Query pauses them while the browser is offline and
resumes on reconnect (US-2.1). The composable file exports one options object that every
autosave mutation spreads:

- `retry`: up to 4 attempts, only for network errors, `5xx` and `429` (US-2.3).
- `retryDelay`: 2, 4, 8, 16 s with jitter. For `429`, at least `Retry-After` (US-2.5), capped
  at 60 s. A longer `Retry-After` ends the retries: status `failed`.
- No `onError` toast in the mutation. The composable shows one toast when the status turns
  `failed`, and not again until a save succeeded (US-2.2).

**Workspace.** Each autosave mutation takes the workspace id in its variables, read when the
save is queued. Never `toValue(useActiveWorkspaceId())` inside `mutationFn`: a follow-up or a
retry after a workspace switch would hit the other workspace's URL (US-5.2).

**Mutation key.** Each autosave mutation has a `mutationKey` per resource, e.g.
`['autosave', 'document', id]`. A detail page checks `useIsMutating` for that key and waits
before it mounts the editor, so a refetch can't show content older than a pending save (US-3.5).

`409` and `412` count as invalid, not retried. The email draft keeps its own conflict handling
(`extractConflictingDraft`) inside its `save` function. A later version check can map them to
a `conflict` status without changing the callers.

## Discarding

A queue with `isRecordDiscarded` drops its edits instead of saving them, and reports no failure.
An email draft answers from the mutation cache: the discard is pending or done. It holds from the
moment any caller of `useDiscardEmailDraft` starts, before the draft leaves the cached lists and
the composer unmounts. A failed discard counts as not discarded, so saving works again. A save in
flight skips its refetch then, which would bring the draft back.

## Leaving the page

**Pending registry.** A module-level set in `autosave-queue.ts` holds every queue with unsaved
edits or a save in flight, also after its component unmounted. It owns the one `beforeunload`
listener. Several autosaves on one page (task title and description) share it.

- **Route change:** `onBeforeRouteLeave` calls `saveNow()` on every queue of the page without
  awaiting (US-3.1). If any is `failed` or `blocked`, one confirm dialog asks first (US-3.2,
  US-5.3). Leaving anyway calls `discardAndStop()` on those queues, then each one's
  `onLeaveWithoutSaving` option of `useAutosave`.
- **Dropping the text:** `onMutate` already wrote the unsaved text into the query caches. The
  callback removes the record's cached copies, so the next visit reads the server (US-3.6). The
  account-wide draft list is only refetched, because it is shown beside the open thread. No
  snapshot and rollback in `onError`: task title and description save separately and would
  overwrite each other. A save that fails after the user already left keeps its cached text.
- **Params change:** `onBeforeRouteUpdate` runs the same logic, so switching the email thread or
  opening a subtask counts as leaving. A query-only change (filters) neither asks nor saves.
- **Unmount:** `onScopeDispose` calls `saveNow()` unless discarded. The rich-text editor is destroyed
  in `onUnmounted`, so it can still be read then. While a save is in flight, `saveNow()` reads the
  follow-up's content at once. The queue stays in the
  registry until its saves settle, so a save in flight and its follow-up still run (US-3.5).
- **Tab hidden:** `visibilitychange` to `hidden` calls `saveNow()` (US-3.4). No `keepalive`:
  it caps the body at 64 KiB, which a large document exceeds.
- **Tab close or reload:** the registry's `beforeunload` listener is registered only while the
  set is not empty and triggers the browser prompt (US-3.3). A reload within 2 s of typing
  prompts too; accepted.
- **Reopen:** each document, task and email draft save mutation writes the sent content into its
  query caches in `onMutate`, so a reopen during the save shows the latest edits (US-3.5). The
  email draft composer also waits with `useAutosaveSettled`.

## Call sites

| Form                       | File today                                                     | Notes                                                                                                                                   |
| -------------------------- | -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Document content           | `features/document/components/DocumentEditor.vue`              | New `useAutosaveDocument` mutation: no folder or list refetch                                                                           |
| Task description           | `features/task/components/TaskDescriptionEditor.vue`           |                                                                                                                                         |
| Task title                 | `pages/tasks/[taskId]/index.vue`                               |                                                                                                                                         |
| Workflow steps             | `features/workflow/composables/useWorkflowAutosave.ts`         | `isEqual` compares `definitionKey`, so position-only changes stay unsaved; `canSave` maps to `blocked`                                  |
| Workflow settings          | `features/workflow/composables/useWorkflowSettingsAutosave.ts` | `blocked` for an empty name or a too long description                                                                                   |
| Email draft                | `features/email/components/EmailComposer.vue`                  | Send awaits `saveNow()` (US-4.3); `flush` = `context.isFlush`; sent calls `discard()`; `blocked` for a too long subject; see Discarding |
| Email category description | `features/email/components/EmailSettingsCategories.vue`        | Row extracted to its own component with one `useAutosave` each (US-4.2)                                                                 |

`AUTOSAVE_DELAY_MS` in the workflow composables and the per-file constants go away.
`WorkflowSaveState` becomes `AutosaveStatus`. `StatusSaveButton` keeps `SaveStatus` for the
three states it shows; workflows render `blocked` as today.

## Testing

**Unit (Vitest)** in `apps/web/test/autosave-queue.test.ts`: `vi.useFakeTimers()` and a fake
`save` that the test resolves or rejects by hand. Covers the timing, one save in flight, the
newest-content follow-up, the status order and the retry rules. Setup: `vitest` as a dev
dependency of `apps/web`, a `vitest.config.ts` with the `~` alias and the `node` environment, a
`test` script, and a CI step `pnpm --filter @repo/web test` next to the editor and workflow
package tests.

**e2e (Playwright)** in `apps/web/e2e/autosave/`. `page.clock` controls the timers. `page.route` holds,
delays, fails or answers `429` for the save requests. `context.setOffline()` simulates the
dropped connection. A tab switch is a dispatched `visibilitychange`. The tab-close prompt uses
`page.close({ runBeforeUnload: true })` and the `dialog` event.

## Extension points

- Axis: the form that autosaves. Contract: `AutosaveOptions<T>`.
- Known variants: the seven call sites above (#540).
- Adding one: a mutation that spreads the autosave mutation options, one `useAutosave` call,
  one smoke test.
- Not abstracted: conflict handling (no version check yet, #542), offline storage, keepalive,
  a separate offline status (a paused save shows `saving`; the registry still guards tab close).
- Packages considered: TanStack Query `scope` (no merging), TanStack DB paced mutations (needs
  its collection model). Neither adopted.
- Test runner: `vitest` (MIT, 5.1.2 released 2026-11-30, about 200 M weekly downloads, 13
  small direct dependencies, no native builds; peer `vite` ^6 to ^8 fits the app's 8.4).
  Dev dependency of `apps/web` only. Rejected: `bun test` (doesn't load the Vite config or
  aliases), `@nuxt/test-utils` with a DOM environment (not needed for plain TypeScript; revisit
  for component tests).
