# Data prefetching standard (PRD)

> **Status: implemented** (2026-12-11, PR #575). Issue #578.

Spec format: [v2](../../README.md#spec-formats)

When a user shows intent to open a record (hover or focus on its link), the web starts loading
the data the record's page needs. By the time they click, the request is often done, and the
page opens with content instead of a loading state.

The research behind it, with sources, is in
[data-prefetching-research.md](../reference/data-prefetching-research.md).

## Problem

- Nuxt prefetches a page's code on every link, but not its data: the web runs with `ssr: false`
  and loads data through TanStack Query. So every detail page waits for its API request after
  the click.
- Without a standard, each list would invent its own trigger, timing and cache key. Duplicated
  keys drift, and a viewport trigger would send one request per visible row.

## Goals

- A detail page opened from a list shows its content without a loading state, when the user
  hovered or focused the link first.
- One way to add prefetching to a link, so every list behaves the same.
- **Success signal:** no detail page has its own prefetch timing or a second copy of its query key.

## Non-goals

- Code prefetching. Nuxt owns it (on by default, when a link becomes visible). Never rebuild it.
- Prefetching lists, search results, infinite queries or anything a page loads after first paint.
- Predicting navigation without intent (on page load, on visibility, from analytics).

## Rules

- **R1 Intent only.** Data is prefetched when a mouse rests on a link or keyboard focus
  reaches it, after a delay of 100 ms that is cancelled when the pointer leaves or focus moves
  on. Never on render, on visibility or on touch: a finger crossing a row while scrolling is
  not intent, and a tap leaves no time to gain.
- **R2 One request per intent.** Prefetch only the record's detail query. A page that also
  loads a larger query (a dataset's rows) loads that after the click.
- **R3 Same key, same fetcher.** The feature's `use*Api.ts` declares one query options builder
  per prefetched query. The page's `useGet*` and the link's `usePrefetch*` both use it. A query
  key is never written twice.
- **R4 The cache decides freshness.** Prefetching goes through `queryClient.query` (TanStack
  Query deprecated `prefetchQuery`) with the query's own `staleTime`. Fresh data is not fetched
  again.
- **R5 Fire and forget.** A prefetch never shows a toast, a spinner or an error, and it is
  not retried (`retry: false`). If it fails, the page's own query retries and shows its error
  state.
- **R6 Safe reads only.** Prefetch only side-effect-free `GET` requests. Never an endpoint that
  marks something read, counts a view, spends credits or starts a job.
- **R7 No prefetch for uncached queries.** A query with `gcTime: 0` or `staleTime: 0` (chat)
  gets no prefetch: the entry would be dropped or refetched at once.
- **R8 Respect data saving.** No data prefetch when the browser reports reduced data usage.
- **R9 Same scope as the page.** The prefetch uses the same API client, session and workspace
  as the page. Without an active workspace it does nothing.
- **R10 Never over a pending save.** A read that lands after a save's cache write would put
  old content back as fresh, and the next edit would save on top of it. Both directions are
  closed:
  - **R10a, save side:** a save cancels the record's running detail reads before it writes the
    cache (`cancelQueries` in `onMutate`, the TanStack Query pattern).
  - **R10b, read side:** a prefetch is skipped while a save of the record is in flight.
    Every autosave mutation carries `autosaveMutationKey`, so both sides can find it.
- **R11 Changes from a list update the detail.** Prefetching creates detail cache entries for
  records the user never opened. Every change made from a list (rename, move, lock, delete)
  updates or invalidates the record's detail key, not only the list.
- **R12 Mark prefetches when reads are counted.** Once the API logs or rate-limits reads (audit
  log, rate limiting), prefetch requests carry a marker so they don't count as views or
  against limits. Until then no marker is sent.

## User stories

Roles: user (any signed-in user).

### US-1 Open a record without waiting (P1)

As a user, I want a record's page to show its content as soon as I open it from a list, so
that moving between a list and its records feels instant.

- **US-1.1** Given a list, when the user rests the pointer on a row for the delay and then
  opens it, then the record's page shows the record (name and details) without a loading
  state.
- **US-1.2** Given a list, when the pointer passes over several rows without resting, then no
  record data is requested.
- **US-1.3** Given a record whose data was loaded less than the query's stale time ago, when
  the user rests on its row again, then no new request is sent.
- **US-1.4** Given the prefetch request fails, when the user opens the record, then the page
  loads it normally and shows its own error state if that fails too.
- **US-1.5** Given the browser reports reduced data usage, when the user rests on a row, then
  no record data is requested.
- **US-1.6** Given a record with a save still in flight, when the user rests on its row and
  then opens it, then the page shows the saved content, never the content from before the save.
- **US-1.7** Given a touch screen, when a finger crosses rows while scrolling the list, then no
  record data is requested.

## Testing

| Criterion | Level            | Folder          |
| --------- | ---------------- | --------------- |
| US-1.1    | e2e (Playwright) | `apps/web/e2e/` |
| US-1.2    | e2e (Playwright) | `apps/web/e2e/` |
| US-1.3    | e2e (Playwright) | `apps/web/e2e/` |
| US-1.4    | e2e (Playwright) | `apps/web/e2e/` |
| US-1.5    | e2e (Playwright) | `apps/web/e2e/` |
| US-1.6    | e2e (Playwright) | `apps/web/e2e/` |
| US-1.7    | e2e (Playwright) | `apps/web/e2e/` |

The e2e tests count detail requests with `page.route`. One list is enough: the rules live in
the shared link cell, not in each list.

## How it is enforced

- **One entry point.** `ListTitleCell` takes a `prefetch` callback and owns the delay, the
  cancel, the mouse-only check and the data-saving check (R1, R8). Lists pass a function; they
  never time it.
- **One prefetch helper.** `usePrefetchRecord` passes `retry: false`, swallows errors and skips a
  record with a pending save (R5, R10b). Each feature's `usePrefetch*` adds only its builder
  and workspace check.
- **One autosave definition.** `autosaveMutationOptions(resource, id, detailKey)` always sets the
  mutation key and cancels running detail reads (R10a). An autosave without a key can't be
  written.
- **One builder per query.** `useGet*` and `usePrefetch*` share the builder in the feature's
  `use*Api.ts` (R3). Reviewers reject a second copy of a query key.
- **Clean-code skill, rule 18**, names `ListTitleCell`'s `prefetch` as the way to prefetch a list row's data.
- **e2e tests** for US-1.1 to US-1.7.

A second link type that needs prefetching (a card, a search result) moves the timing out of
`ListTitleCell` into a shared composable. Until then it stays in the one component that uses it.

## Decisions

- **Intent, not visibility.** A list of 20 rows on visibility sends 20 requests per page view,
  most for records nobody opens. Intent sends about one per opened record. Lost: Nuxt's own
  `link:prefetch` hook with a path-to-query table. It fires on visibility by default and adds a
  routing layer between links and their queries.
- **Per-feature builders, not a generic prefetch registry.** Keys and fetchers stay next to
  the queries they belong to, and a feature can't prefetch a query its page doesn't use. Lost:
  one central table of prefetchable routes.

## Standards checklist

- **Deletion:** n/a. No stored data.
- **Retention:** n/a. Prefetched entries live in the in-memory query cache and follow `gcTime`.
- **Erasure:** n/a.
- **Docs:** none. Prefetching is not visible as a feature; pages only open faster.
