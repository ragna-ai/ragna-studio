---
type: reference
---

# Data prefetching: research

Reference doc, not a PRD. Research behind [the data prefetching standard](../data-prefetching/prd.md).
Checked on 2026-12-11 against the current docs of each project.

## Two kinds of prefetching

| Kind | What it loads                                          | Who owns it here                      |
| ---- | ------------------------------------------------------ | ------------------------------------- |
| Code | The target page's JavaScript chunks                    | Nuxt, on every `NuxtLink`, by default |
| Data | The API responses the target page needs to show itself | Us, through TanStack Query            |

Nuxt 4.7.1 (`node_modules/nuxt/dist/app/components/nuxt-link.js`) prefetches route components
and calls the `link:prefetch` hook. By default this happens when a link becomes visible, and
never in dev. The hook loads payloads only for prerendered pages. The web runs with `ssr: false`,
so Nuxt never preloads our data.

## How others do it

| Project         | Data preload                                                                       | Trigger and timing                                                        |
| --------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| SvelteKit       | `data-sveltekit-preload-data="hover"`, set on `<body>` in the default template     | Hover (mouse rests), `touchstart` on mobile                               |
| React Router    | `<Link prefetch="intent">` prefetches "data and module"                            | Hover or focus. Default is `none`                                         |
| TanStack Router | `defaultPreload: 'intent'` runs the route's loaders                                | 50 ms delay on hover or focus, cancelled on leave. Touch preloads at once |
| Next.js         | Prefetches the route on `<Link>`, including server-rendered data for static routes | In the viewport, production only                                          |
| TanStack Query  | `queryClient.query` warms the cache (`prefetchQuery` is deprecated since 5.x)      | Wherever the app calls it                                                 |

What they agree on:

- **Intent, not visibility, for data.** Frameworks that preload data on visibility do it for
  server-rendered static routes. Client-fetched data waits for hover, focus or touch.
- **A short delay.** TanStack Router waits 50 ms and cancels if the pointer leaves, so a pointer
  passing over a list doesn't fire a request per row.
- **The cache decides freshness.** TanStack Router recommends a preload stale time of `0` when
  TanStack Query owns the cache, so the query's own `staleTime` decides.
- **Fire and forget.** TanStack Query: the page's own query retries and shows errors, so the
  prefetch call ignores them. Unused prefetched data is dropped after `gcTime`.
- **Respect data saving.** SvelteKit skips data and code preloading when the browser reports
  reduced data usage (`navigator.connection.saveData`).
- **False positives cost requests.** SvelteKit: a hover doesn't always lead to a click. For
  data that changes fast, preload on `tap` or not at all.

## Prefetching next to pending writes

- **Mutation side, the documented fix.** TanStack Query's optimistic-updates guide cancels
  outgoing fetches of the key in `onMutate` (`cancelQueries`), "so they don't overwrite our
  optimistic update". TkDodo calls the gap the "window of inconsistency": a fetch already in
  flight lands after the cache write and reverts it.
- **Read side, our gap.** `cancelQueries` only stops fetches running when the write starts. A
  prefetch that starts while the write is still in flight is not covered by any source found.
  The idiom for checking writes from elsewhere is a `mutationKey` plus an imperative
  `queryClient.isMutating({ mutationKey })` (TkDodo; `useMutationState` in the guide).
- **Cancelled prefetches.** A cancelled `query()` rejects. A prefetch that swallows errors
  (`.catch(noop)`) treats it like any other failure.
- **One definition per query.** TkDodo: define key and fetcher together once (`queryOptions`)
  and reuse the object for `useQuery`, prefetching and `getQueryData`. "Separating QueryKey
  from QueryFunction was a mistake." The same applies to mutation keys.
- **Abort signals.** A fetch only stops when the `queryFn` passes TanStack's `signal` to the
  request. Our builders do.

## Sources

- [Nuxt: `<NuxtLink>`](https://nuxt.com/docs/api/components/nuxt-link), prefetch and `prefetchOn`.
- [SvelteKit: link options](https://svelte.dev/docs/kit/link-options).
- [React Router: `<Link>` prefetch](https://reactrouter.com/api/components/Link).
- [TanStack Router: preloading](https://tanstack.com/router/latest/docs/framework/react/guide/preloading).
- [TanStack Query (Vue): prefetching](https://tanstack.com/query/latest/docs/framework/vue/guides/prefetching).
- [VueUse: `useNetwork`](https://vueuse.org/core/useNetwork/), exposes `saveData`.
- [TanStack Query (Vue): optimistic updates](https://tanstack.com/query/latest/docs/framework/vue/guides/optimistic-updates).
- [TkDodo: Concurrent optimistic updates](https://tkdodo.eu/blog/concurrent-optimistic-updates-in-react-query).
- [TkDodo: The Query Options API](https://tkdodo.eu/blog/the-query-options-api).
