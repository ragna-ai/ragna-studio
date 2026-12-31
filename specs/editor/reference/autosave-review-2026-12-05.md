---
type: reference
---

# Autosave: review and research (2026-12-05)

Context: issue #540. Typing in a document sent a PATCH about every 1 to 2 s.
The first report looked like a rate limit; it was most likely a flaky
connection. The web app has seven autosaves, each hand-rolled.

## Current autosaves

| #   | Where                                                      | Delay  | One save at a time   | Flush on leave |
| --- | ---------------------------------------------------------- | ------ | -------------------- | -------------- |
| 1   | Document content (`DocumentEditor.vue`)                    | 1 s    | no                   | unmount        |
| 2   | Task description (`TaskDescriptionEditor.vue`)             | 1 s    | no                   | unmount        |
| 3   | Task title (`pages/tasks/[taskId]/index.vue`)              | 1 s    | no                   | unmount        |
| 4   | Workflow definition (`useWorkflowAutosave.ts`)             | 800 ms | queue, no coalescing | window blur    |
| 5   | Workflow settings (`useWorkflowSettingsAutosave.ts`)       | 800 ms | queue, no coalescing | window blur    |
| 6   | Email draft (`EmailComposer.vue`)                          | 1 s    | no                   | before send    |
| 7   | Email category description (`EmailSettingsCategories.vue`) | 600 ms | no                   | none           |

None has a max wait or retries. #7 shares one debounce across all
categories, so an edit to category A is dropped when B is edited within
600 ms. Document autosave also refetches folders on every save.

No rate limiter answers a document PATCH today: better-auth limits only
`/api/auth/*`, Traefik has no `rateLimit` yet (ragna-infra PRD, before
launch), CrowdSec bans answer 403.

## Research findings

1. **Debounce plus max wait, one request in flight, coalesce the rest.**
   Edits during a save only mark the draft dirty; when the save settles,
   exactly one follow-up save sends the newest snapshot. Example values
   from one project: 2 s debounce, 15 s max wait, retries at 2, 4, 8,
   16, 30 s with jitter. Never show "Saved" before the server confirmed
   the latest content.
2. **TanStack Query `scope` serialises mutations but does not coalesce.**
   Every queued save still runs, stale ones included. Mutations don't
   retry by default (`retry` option). With the default network mode,
   mutations pause while the browser is offline and resume on reconnect.
3. **Client ordering fixes one tab only.** A second tab, another device or
   any other writer still overwrites under last-write-wins. The standard
   fix is optimistic concurrency: a version column, the version sent with
   each write (`If-Match` → 412, or `expectedVersion` → 409), a
   conditional `UPDATE ... WHERE version = $n`, and the new version in
   the response. In RAGNA Studio, agents write documents (`editDocument`)
   and tasks (`updateTask`, task agent runs), so an open editor can
   silently overwrite an agent's edit today.
4. **Page exit.** `visibilitychange` to `hidden` is the last reliable
   moment to save, `pagehide` the fallback. `fetch` with `keepalive`
   survives the page, but the body is capped at 64 KiB, so a large
   document can't be flushed that way. `beforeunload` is for the
   "unsaved changes" prompt only, registered only while there are
   unsaved changes. `unload` is deprecated.
5. **Real-time co-editing** (Yjs, Tiptap collaboration) replaces
   whole-document saves with deltas. Out of scope here.

## Review of the first proposal

The first proposal was one shared composable with a 2 s debounce, 10 s
max wait, one save in flight, retry with backoff, and on route change
awaiting the save with a confirm on failure, plus a `keepalive` flush on
tab close. Reviewed against the findings above:

- **Kept:** the shared composable (seven call sites with one policy is
  real duplication), the timing, one save in flight with merging, no
  new dependency.
- **Retries:** use the TanStack Query mutation `retry` and `retryDelay`
  instead of a hand-written loop. The default network mode pauses them
  offline. Retry only network errors, `5xx` and `429` (honour
  `Retry-After`).
- **Route change:** don't await the save. The request outlives the page,
  and waiting freezes the app on a slow connection. Confirm only when
  the latest save failed. The pending follow-up save must survive the
  unmount.
- **Tab close:** no `keepalive` flush (64 KiB cap). Save on
  `visibilitychange` and show the `beforeunload` prompt only while edits
  are unsaved.
- **API shape:** `markChanged()` plus a lazy `getValue`, not a deep
  watcher, so the rich-text editor serialises once per save.
- **Reopen:** write the sent content into the detail query cache, so a
  quick reopen doesn't show the pre-save copy.
- **Email draft:** debounced saves write to RAGNA Studio only; the
  provider write-back runs on `flush` (unmount, send). Provider rate
  limits are no concern for the debounce.
- **Tests:** `apps/web` has no unit runner, only Playwright. Playwright
  can drive the clock (`page.clock`), the network (`page.route`,
  `setOffline`) and the `beforeunload` dialog.
- **Out of scope, biggest risk:** last-write-wins against agents and
  second tabs (finding 3). Needs its own issue.

The result is [PRD #540](../540-autosave/prd.md) and its
[design](../540-autosave/design.md).

## Questions and answers

**Is the 429 a server rate limit?** No limiter answers this route today
(see above). A dropped connection fails the fetch, and each failure
toasts, which reads like rate limiting.

**Is a shared composable the right call, or fix each place?** Shared.
All seven need the same timing, ordering, retry and exit rules. Fixed in
place, they drift again, as they did already (three copies of the same
code, two other variants).

**Why not TanStack Query `scope`?** It runs saves one after another but
still sends every queued one, so stale content goes over the wire. We
need "one in flight, one pending, newest wins".

## Sources

- [Overmind OVE-748: draft autosave with debounce, retry, offline](https://github.com/wojciechlesniak/overmind/issues/748)
- [QRBasedEMSChecksheet #138: out-of-order autosave writes](https://github.com/rjb4200/QRBasedEMSChecksheet/issues/138)
- [colophon #35: concurrent autosaves persist stale values](https://github.com/nickrobison/colophon/issues/35)
- [SillyTavern #5567: latest-wins request coalescing](https://github.com/SillyTavern/SillyTavern/pull/5567)
- [TanStack Query: mutations guide](https://tanstack.com/query/latest/docs/framework/vue/guides/mutations)
- [TanStack Query RFC #7126: scoped mutations](https://github.com/TanStack/query/discussions/7126)
- [TanStack Query discussion #2292: debounced mutations](https://github.com/TanStack/query/discussions/2292)
- [TanStack DB: paced mutations](https://tanstack.com/db/latest/docs/guides/mutations)
- [Chrome: Page Lifecycle API](https://developer.chrome.com/docs/web-platform/page-lifecycle-api)
- [MDN: RequestInit `keepalive`](https://developer.mozilla.org/en-US/docs/Web/API/RequestInit)
- [objectui #11773: tabs overwrite each other without If-Match](https://github.com/objectstack-ai/objectui/issues/11773)
- [restfulapi.net: optimistic concurrency with ETag and If-Match](https://restfulapi.net/optimistic-concurrency-etag-if-match/)
