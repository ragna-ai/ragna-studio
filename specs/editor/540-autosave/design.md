# Autosave: design

> Belongs to [prd.md](./prd.md), issue #540. Web only: no API, schema or package changes.

## Shape

One composable, `useAutosave`, in `apps/web/app/composables/useAutosave.ts`. Each form keeps its
own mutation and passes a save function in. The composable owns the timing, the single save in
flight, the status and the page-exit handling.

```ts
export type AutosaveStatus = 'saved' | 'saving' | 'failed' | 'blocked';

export interface AutosaveOptions<T> {
  /** Called only when a save starts, so the editor serialises once per save, not per keystroke. */
  getValue: () => T;
  save: (value: T) => Promise<unknown>;
  /** False keeps the edits unsent and the status `blocked` (workflow validation). */
  canSave?: MaybeRefOrGetter<boolean>;
  delayMs?: number; // default 2000
  maxWaitMs?: number; // default 10000
}

export interface Autosave {
  status: ComputedRef<AutosaveStatus>;
  hasUnsavedChanges: ComputedRef<boolean>;
  /** The form calls this on every edit. */
  markChanged: () => void;
  /** Saves now. Resolves false when the edits could not be saved. */
  saveNow: () => Promise<boolean>;
}
```

`markChanged()` plus a lazy `getValue` replaces a deep watcher: serialising a rich-text editor
on every keystroke is the expensive part (US-1.3).

## Save loop

State: `isDirty`, `inFlight: Promise | null`, `hasFailed`, a debounce timer and a max-wait
timer started by the first unsaved edit.

1. `markChanged()` sets `isDirty`, clears `hasFailed`, restarts the debounce timer and starts
   the max-wait timer if none runs (US-1.1, US-1.2).
2. A timer fires, or `saveNow()` is called: if a save is in flight, do nothing; its `finally`
   starts the next one (US-1.3). Otherwise clear both timers, clear `isDirty`, read
   `getValue()` and call `save(value)`.
3. On success: if `isDirty` is set again, start the next save at once. Status is `saved` only
   when nothing is dirty and nothing is in flight (US-1.5).
4. On failure after retries: set `isDirty` again and `hasFailed` (US-2.2). No new save until
   the next edit or `saveNow()` (US-2.4).

Status, in order: `blocked` when `canSave` is false and edits wait; `failed` when `hasFailed`;
`saving` when dirty, a timer runs or a save is in flight; else `saved`.

## Retries

Retries live in the mutation, so TanStack Query pauses them while the browser is offline and
resumes on reconnect (US-2.1). The composable file exports one options object that every
autosave mutation spreads:

- `retry`: up to 4 attempts, only for network errors, `5xx` and `429` (US-2.3).
- `retryDelay`: 2, 4, 8, 16 s with jitter. For `429`, at least `Retry-After` (US-2.5).
- No `onError` toast in the mutation. The composable shows one toast when the status turns
  `failed`, and not again until a save succeeded (US-2.2).

`409` and `412` count as invalid, not retried. The email draft keeps its own conflict handling
(`extractConflictingDraft`) inside its `save` function. A later version check can map them to
a `conflict` status without changing the callers.

## Leaving the page

- **Route change:** `onBeforeRouteLeave` calls `saveNow()` without awaiting (US-3.1). If the
  status is `failed`, it asks first with the existing confirm dialog (US-3.2).
- **Unmount:** `onScopeDispose` calls `saveNow()`. The promise chain does not depend on the
  component, so a save in flight and its follow-up still run (US-3.5).
- **Tab hidden:** `visibilitychange` to `hidden` calls `saveNow()` (US-3.4). No `keepalive`:
  it caps the body at 64 KiB, which a large document exceeds.
- **Tab close or reload:** a `beforeunload` listener, registered only while
  `hasUnsavedChanges` or a save is in flight, triggers the browser prompt (US-3.3).
- **Reopen:** each document and task save mutation writes the sent content into its detail
  query cache in `onMutate`, so a reopen during the save shows the latest edits (US-3.5).

## Call sites

| Form                       | File today                                                     | Notes                                                                               |
| -------------------------- | -------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Document content           | `features/document/components/DocumentEditor.vue`              | New `useAutosaveDocument` mutation: no folder or list refetch                       |
| Task description           | `features/task/components/TaskDescriptionEditor.vue`           |                                                                                     |
| Task title                 | `pages/tasks/[taskId]/index.vue`                               |                                                                                     |
| Workflow steps             | `features/workflow/composables/useWorkflowAutosave.ts`         | Keeps `definitionKey` to skip position-only changes; `canSave` maps to `blocked`    |
| Workflow settings          | `features/workflow/composables/useWorkflowSettingsAutosave.ts` | `blocked` for an empty name                                                         |
| Email draft                | `features/email/components/EmailComposer.vue`                  | Send calls `saveNow()` and awaits it (US-4.3); provider write-back stays on `flush` |
| Email category description | `features/email/components/EmailSettingsCategories.vue`        | One `useAutosave` per category row (US-4.2)                                         |

`AUTOSAVE_DELAY_MS` in the workflow composables and the per-file constants go away.
`WorkflowSaveState` becomes `AutosaveStatus`. `StatusSaveButton` keeps `SaveStatus` for the
three states it shows; workflows render `blocked` as today.

## Testing

Playwright in `apps/web/e2e/autosave/`. `page.clock` controls the timers. `page.route` holds,
delays, fails or answers `429` for the save requests. `context.setOffline()` simulates the
dropped connection. A tab switch is a dispatched `visibilitychange`. The tab-close prompt uses
`page.close({ runBeforeUnload: true })` and the `dialog` event.

## Extension points

- Axis: the form that autosaves. Contract: `AutosaveOptions<T>`.
- Known variants: the seven call sites above (#540).
- Adding one: a mutation that spreads the autosave mutation options, one `useAutosave` call,
  one smoke test.
- Not abstracted: conflict handling (no version check yet), offline storage, keepalive.
- Packages considered: TanStack Query `scope` (no merging), TanStack DB paced mutations (needs
  its collection model). Neither adopted; no new dependency.
