# E2E tests

Playwright drives the real web app against the real API, with the AI providers mocked.

Tests check behaviour only: what the user can do and what happens. Never assert design (positions, sizes, spacing, colours, classes); that is a visual review against the design.

## Run

One-time setup:

```bash
pnpm --filter @repo/api test:setup
pnpm --filter @repo/web exec playwright install chromium
```

Then:

```bash
pnpm test:e2e
```

Playwright starts its own API (port 3110) and a production build of the web app (port 3100). The first run builds the app and takes about a minute. It never reuses the dev servers on 3000 and 3010.

## How it works

- The API runs with the same preloads as `bun test` (`pnpm --filter @repo/api serve:e2e`), so queues, mail and AI providers are mocked.
- `e2e/reset-database.setup.ts` runs once: `apps/api/test/e2e/seed-user.ts reset` empties `studio_test` and seeds the language model.
- Tests run in parallel: 4 workers in CI, 2 locally (`workers` in `playwright.config.ts`). Each worker seeds its own owner (with credits), organization member and workspace the first time it runs a test, through the worker-scoped fixture in `e2e/fixtures.ts`. The session cookies go to `e2e/.auth/owner-<n>.json` and `member-<n>.json` (gitignored). `page` and `request` run as the worker's owner, so a test can change its user or workspace without affecting other workers.
- Import `test` from `./fixtures`, never from `@playwright/test`. Read the worker's workspace id with `readWorkspaceId()` from `./worker-accounts`. The member session is the `workerAccounts.member` fixture value.
- Keep tests independent: create what a test needs with a unique name, and never assert a count over the whole workspace. Platform-wide data (the language model) is shared by all workers: don't change it.
- The API test suite and the e2e run share `studio_test`. They serialize through a Postgres advisory lock, so a second run waits until the first one ends.

## Cost

Every e2e second counts toward CI minutes. Before writing a spec:

- **Lowest level that proves it.** A criterion an API or unit test can prove gets no e2e test.
  e2e is for journeys that need the browser: the web and the API wired together.
- **Wait for events, never for time.** Use `expect(...)` and `waitForResponse`. No
  `waitForTimeout`, no polling loops, no raised timeouts.
- **Mocks answer instantly.** A delayed or slow mock needs a reason no faster test can cover.
- **Share setup.** A test that needs the same seeded data as an existing spec goes into that spec.
- **`--repeat-each` is for local diagnosis only.** Never in CI config or package scripts.
