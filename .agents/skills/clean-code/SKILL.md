---
name: clean-code
description: Apply when writing or changing code in this repo. Produces clean, human-readable, maintainable code that a junior can follow. Use for any edit, refactor, or new feature.
---

Write code the next person can read and change without asking you. Assume that person is a junior.

## Rules

1. **Name for intent.** Variables, functions, files say what they do. No `data`, `tmp`, `handle2`. A good name removes the need for a comment. For exported names, packages and columns, follow [Naming](#naming).
2. **Small, single-purpose functions.** One job each. If you need "and" to describe it, split it.
3. **Match the surrounding code.** Copy the file's existing naming, structure, and idioms. Consistency beats personal preference.
4. **Same knowledge, one place (DRY).** Deduplicate real shared knowledge (a schema, a constant, a rule). Do NOT merge code that only _looks_ similar but changes for different reasons.
5. **Prefer boring (KISS).** Pick the obvious solution over the clever one. No abstraction layer with a single user, unless a second variant is already known (see rule 6).
6. **Don't build for "later" (YAGNI).** Solve the current requirement. Speculative variants get no abstraction. A known next variant (named in an issue, PRD or by the user) does get a seam now, with only the first implementation built. Load the system-design skill for that.
7. **Validate at the boundary.** Parse and check external input (request, env, third-party response) before using it.
8. **Handle the unhappy path.** Loading, empty, and error states. Don't swallow errors silently.
9. **Comment only when the code can't say it.** Default to no comment. Every comment has a reader who would make a mistake without it. See [Comments](#comments).
10. **Leave it cleaner.** Remove dead code, unused imports, and stray console logs you touch.
11. **Prefer early returns.** Guard invalid cases up front and return. Avoid deep `if/else` nesting or `state ? :` chains; keep the happy path at the left margin.
12. **No spec references in code.** Never cite `specs/...` files, PRD section names or decision numbers in comments, test names or strings. Write the reason itself; specs are snapshots that drift, and the commit or PR is where code links to its spec. CI fails on `specs/` in code files (see the allowlist in `.github/workflows/ci.yml`).

## Comments

Before writing one, ask: **who would make a mistake without it, and would they be looking here?** Nobody: leave it out. Somewhere else: put it there.

| Reader                                 | What they need                                          | Where it goes       |
| -------------------------------------- | ------------------------------------------------------- | ------------------- |
| Everyone                               | What this is                                            | The name, the type  |
| The caller, who doesn't open this file | What the signature doesn't show                         | `/** */`            |
| The editor of this line                | What breaks if they "fix" it                            | `//`                |
| The editor, about behaviour            | What must keep working                                  | A test              |
| The reviewer                           | Why this change, what else you tried, what you left out | PR, commit, report  |
| Whoever redesigns it                   | Research, comparisons, trade-offs                       | `specs/<area>/`     |
| Whoever plans the work                 | What is missing or wrong                                | An issue            |

1. **`/** */` is for callers.** Units, limits, what `null` or a missing value means, errors thrown, side effects, what the caller must do first. Most exports need none. Never how it works inside.
2. **`//` is for editors.** Vendor quirks, ordering and races, security and tenancy, code that looks wrong but is deliberate. Put it at the line it protects, also when that line is an export.
3. **Write for a stranger next year.** Nothing about this task, your scope, the old code, who calls it, or how you verified it.
4. **Say the consequence.** "Saved before the fetch, so an outage never loses the quote", not "save the quote first".
5. **As short as the reason allows.** Usually one line, never over 50 words. If it needs more, the reasoning belongs in one of the other places, and the comment keeps only the conclusion.
6. **Move reasoning, don't lose it.** Before you delete or shorten a comment, check whether its reason exists elsewhere. If it still matters and doesn't, move it first. An exploitable gap never goes into a public comment, spec or issue.
7. **Update or delete it with the code.** A wrong comment is worse than none.

Bad, a report to the reviewer: `// No retry here, out of scope for this slice. Same reasoning as email-sync.`

Good, the caller has to handle it: `/** Null when the workspace has no billing account. */`

Good, the editor would be tempted to merge them: `// Two writes on purpose: a provider outage must not lose the quote.`

Section headers in Vue files (see [Vue / Nuxt](#vue--nuxt)) are structure, not comments.

## Naming

Applies to every name another file or person sees: exported functions, types and constants, files, packages and subpaths, DB tables and columns, API fields, i18n keys.

1. **Use the glossary.** Domain terms come from [`specs/glossary.md`](../../../specs/glossary.md). Never use a word from a term's _Avoid_ list for that concept. A new domain term goes into the glossary in the same PR.
2. **Read it at the import site.** Check the name where it's used, with no other context: `import { X } from '@repo/ai/catalog'`. If a reader could take it for something else, rename it.
3. **Name the role, not the origin.** Say what the thing is to its consumer, not where it comes from or how it's built. `agentToolGrants` tells the reader what it is. `integrationTools` only says where the tools come from.
4. **Search before reusing a word.** `grep` the repo for it. If it already means something else, pick another word or qualify it.
5. **Qualify the overloaded words.** `catalog`, `meta`, `config`, `service`, `manager`, `helpers`, `utils`, `common`, `core`, `types`, `model`, `account`, `member`, `admin` and `role` never stand alone in an exported name: write `integrationCatalog`, `organizationRole`.
6. **One concept, one name.** Don't add a synonym for something that already has a name, in the code or in the glossary.
7. **Name callbacks and options for their role at the call site.** A reader of `useX({ ... })` must see what each option does without hovering. Name what the caller decides, not the operation: `isUnchanged(current, lastSaved)`, not `isEqual(a, b)`. Name parameters for which value is which. A method names every effect it has: `discardAndStop()`, not `discard()` when it also stops. A flag that says where a call came from is a union, not a boolean: `trigger: 'now' | 'pause'`, not `isFlush`. If a name only makes sense with its hover doc, rename it.

## TypeScript

1. **No `any`** (oxlint enforces this). Use a real type, a generic, or `unknown` + a narrowing check. Avoid `as` casts; if you must, comment why. oxlint rejects `as unknown as X` outside tests.
2. **Name your types.** Define named `type`/`interface` for object shapes and reuse them. No inline object types in function signatures, return types or props: a function that returns an object returns an exported, named interface.
3. **Infer return types for simple functions; annotate public/exported ones.** A reader should see the contract without running the code.
4. **Parse, don't assume.** Validate external data with Zod (already used here) and derive the type with `z.infer`. Don't hand-write a type that can drift from the schema.
5. **Prefer `type` unions and discriminated unions** over enums or loose strings for fixed sets of values.
6. **Make illegal states unrepresentable.** Use unions/optional fields so bad combinations don't typecheck, instead of guarding at runtime.
7. **`readonly` and `const` by default.** Mutate only when needed.
8. **No non-null `!`.** Narrow with a check or early return instead. oxlint enforces this outside tests.
9. **Name fields at trust boundaries; never merge with `Object.assign`.**
   - Boundaries (DB writes, API responses, external API calls, tool results): build the object from named fields or from a Zod-parsed value. Never `{ ...body }`, `{ ...row }` or `{ ...user }` into a narrower shape. TS doesn't check fields that come from a spread source, so extra fields get through.
   - Same-type copies and state transitions: use spread with overrides, `{ ...part, state: 'approval-responded' }`. Written keys are still type-checked, and fields you didn't mention are kept.
   - No `Object.assign` and no direct mutation to get past a type error. `Object.assign` checks nothing (it returns `T & U`), runs setters and honours a `__proto__` key. If a direct assignment doesn't compile, the type is telling you something: build a new value of the target type. Exception: decorating functions or objects in test mocks. oxlint enforces this (`no-restricted-properties` in `.oxlintrc.json`, off for `packages/testing`).
   - Dynamic records: combine entries, `Object.fromEntries(a.concat(b))`. To drop keys, filter the entries.
   - Array spread and rest parameters are fine.
10. **No `await` nested in a return or call argument.** Assign the awaited value to a named `const` first, then return or pass it: `const members = await listMembers(...); return c.json(members);`, not `return c.json(await listMembers(...))`. The name says what came back, and the async step reads as its own line. Applies to `fn(await x)`, `[].push(await x)`, `{ key: await x }` and `(await x) as T`.
    - Exception in tests: `expect(await x)` and `schema.parse(await response.json())` may stay inline. The assertion or schema already says what came back.
11. **Every `Promise.all` has a visible bound.** `Promise.all(items.map(...))` over data that can grow is an N+1: it hits the API, the database or a vendor once per item, all at once. Use one batch request or query instead (database rules: "No N+1 queries" in AGENTS.md).
    - Fine: a fixed number of calls written in the code, or a list that validation caps at a handful.
    - First ask whether you need it. If the caller knows which one thing to load, let it pass that in: a parent gives the child its own query's `refetch`, instead of the child refetching every cache key the data might come from.

## Vue / Nuxt

1. **`<script setup lang="ts">` + Composition API.** No Options API in new code. Order the block using the section comments in `reference.vue` (Imports → Props → Emits → Refs → Composables → Computed → Functions → Hooks). Keep those comment headers in the file.
2. **Use `~` for imports, not `@`.** `~` is Nuxt's alias for the `app/` srcDir (components, composables, pages, assets). Use `~/components/Foo.vue`, not `@/components/Foo.vue`. Use `~~` only to escape `app/` and reach the project root (e.g. `~/server/` would be wrong; `~~/server/` is correct for server-side files).
3. **Type props and emits.** Use `defineProps<...>()` / `defineEmits<...>()` with a named type, with `withDefaults` for optional props. No untyped props.
4. **Build small, reusable components.** If markup repeats or a template grows past one screen, extract a focused child component. One component, one responsibility.
5. **Extract logic into composables.** Reusable or stateful logic goes in `useX()` composables, not copied between components. Keep templates thin.
6. **Reuse existing UI.** Compose from existing components before building new ones (see shadcn-vue section).
7. **Props down, events up.** Don't mutate props. Use `defineModel` for two-way binding instead of manual prop + emit.
8. **`computed` over methods** for derived state. Keep watchers for side effects only.
9. **Forms = TanStack Form + Zod** (repo standard). Share the Zod schema with the backend; don't re-validate by hand.
10. **Stable `:key` in lists.** Use a real id, never the array index.
11. **No `v-if` on the same element as `v-for`.** Wrap the `v-for` in a `<template>` or `<div>` and put the `v-if` on that wrapper.
12. **No inline styles.** Use Tailwind classes or shadcn-vue variants. No `style="..."` attributes.
13. **No scoped CSS.** Use Tailwind classes, shadcn-vue variants, or add custom classes. Pure utility classes with no `<style>` block or inline styles are preferred. If you must add a `<style>` block, use global styles and avoid `scoped`.
14. **Layout in CSS, not JS.** Size and scroll areas with flex or grid and a `min-h-0` / `min-w-0` chain down to the scroll container. Never measure elements in JS to set a height or width with `:style`.
15. **Translations.** In components and composables, take `const { t } = useI18n()` at the top level and use `t` in callbacks through the closure. Never call `useI18n()` inside a callback, a watcher, after an `await`, or in a plain function: it throws at runtime. Code without a setup context (lib functions, classes, plugins, middleware) uses `useNuxtApp().$i18n`, or better, takes `t` or the finished message as a parameter.
16. **A composable returns what it names.** One composable, one reactive thing, returned directly, e.g. one `useQuery`/`useMutation` per composable. No composable that returns factories for more composables. Logic that needs no setup context (requests, parsing, mapping) stays a plain function, so middleware, plugins and tests can use it too.
17. **Shared component folders.** In `app/components/`, two or more components with the same prefix share a folder named after it, and keep the full name: `status/StatusPill.vue`. A standalone component stays at the root. Feature-only components live in `app/features/<feature>/components/`.
18. **Links and navigation.** A link is `NuxtLinkLocale`, never `NuxtLink`. Code that navigates uses `navigateTo(localePath(...))`. A list row is a link through `ListTitleCell`'s `to` (plus `prefetch` to prefetch its data on hover or focus), never a row click handler.

## shadcn-vue

1. **Use shadcn components first.** For any standard UI element (button, input, dialog, alert, dropdown, etc.) use the shadcn-vue component from `app/components/ui/`. No raw `<button>`/`<input>` or hand-rolled equivalents when a shadcn one exists.
2. **Missing component? Add it, don't rebuild it.** Run `npx shadcn-vue@latest add <component>` from `apps/web/`, then use it. Don't copy markup from another component to fake it.
3. **Use variants, not custom styles.** Reach for the component's props (`variant`, `size`, etc.) before adding classes. Extend variants in the component's `cva` config rather than overriding with one-off Tailwind.
4. **Compose, don't fork.** Build app-specific components by wrapping shadcn primitives. Don't edit the generated `ui/` files except to add shared variants.
5. **Style with `cn()` + Tailwind tokens.** Merge classes via the `cn()` helper and use the theme tokens, not hard-coded colors.
6. **Popover inside a Tooltip.** Put the `Popover` inside the `TooltipTrigger` (wrapped in a `span`), never a `PopoverTrigger` inside a `Tooltip`: reka anchors the popover to the tooltip otherwise.
7. **Design tokens are utilities.** A design value (colour, size, spacing) lives in `@theme` in `main.css` and is used as its generated utility (`px-page`, `w-sidebar`, `bg-canvas`). Never `p-(--token)` or `[var(--token)]` for our tokens; `(--var)` is only for values set at runtime.

## Looking up library details

Check the installed version first: `pnpm why <pkg>`, or the `version` in the package's `node_modules/<name>/package.json`. For API shape (names, parameters, types) read the package's bundled `.d.ts` files and README: they match that version exactly. For guides and concepts use the official docs for that version, never a page for another major. If a docs page names a different version, trust the installed types. Example: `drizzle-orm` here is v1 (`defineRelations()`), and most Drizzle pages on the web still show v0 `relations()`.

## Before finishing

- Would a junior understand this without you in the room?
- Can each function be described in one sentence?
- Does every comment you added have a reader from the [Comments](#comments) table?
- Any duplication that is the _same knowledge_? Any abstraction with one user?
- Does any `Promise.all` or loop send more requests as the data grows?
- Tests/types/lint still green (`pnpm check-types`, `pnpm lint`).

Keep explanation to the user short. Show the code, not an essay.
