---
type: reference
---

# Testing strategy

Which test goes where, and why the suites are built this way. Setup, fixtures and mocks are described
next to the tests:

- [API tests](../../apps/api/test/README.md)
- [Worker tests](../../apps/worker/test/README.md)
- [E2E tests](../../apps/web/e2e/README.md)
- [`@repo/testing`](../../packages/testing/README.md), the shared helpers

## Levels

Pick the lowest level that proves the behaviour.

| Level  | Use it for                                                                | Runner     | Where                                  |
| ------ | ------------------------------------------------------------------------- | ---------- | -------------------------------------- |
| Unit   | Tricky logic without a database: parsers, queues, limits, editor rules    | See below  | `apps/web/test`, or next to the source |
| API    | The default: routes, validation, permissions, services, chat over sockets | bun test   | `apps/api/test/<area>/`                |
| Worker | Job processors and crons                                                  | bun test   | `apps/worker/test/<area>/`             |
| E2E    | Journeys that need the browser, with web and API wired together           | Playwright | `apps/web/e2e/`                        |

Unit tests use Vitest in `apps/web` and `bun test` everywhere else. E2e tests check behaviour, never
design. Purely visual criteria get a visual review.

## Decisions

- **`bun test` for the API and the worker.** Both run on Bun, so the tests use the production runtime.
- **API tests call `app.request()`.** A real request goes through middleware, validation, services and
  the database, without a port. Controllers are thin, so testing them alone proves little.
- **Real Postgres, never a mocked Drizzle.** Mocks miss relation and constraint bugs. The tests use
  their own database, `studio_test`, and refuse to run against any other.
- **Truncate before each test.** One transaction per test doesn't work, because handlers open their own
  connections.
- **API and worker tests run one at a time.** A truncate would wipe the rows of a parallel test. Runs
  in separate processes wait for each other through a Postgres advisory lock. If this gets too slow,
  the answer is one database per test worker, not concurrency on a shared one.
- **E2e tests run in parallel without truncating.** The database is reset once per run. Each Playwright
  worker has its own users and workspace.
- **Real sign-in middleware.** Sign-in needs an external provider, so tests create sessions with
  better-auth's `testUtils` plugin. It is only registered when `NODE_ENV=test`. Seeded users run the
  same signup hooks as real ones.
- **Shared helpers live in `@repo/testing`.** API, worker and e2e tests use the same seeds and fakes.

## What is fake and what is real

Only external services are faked, never our own code.

| Part                                 | In tests                                                                                                            |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| Postgres, auth, services, the AI SDK | Real                                                                                                                |
| AI models                            | Mock models from `ai/test`, returned by the provider factories                                                      |
| Queue (BullMQ, Redis)                | Faked. Tests assert which job was queued                                                                            |
| File storage                         | Upload, download and delete are faked, pure helpers are real                                                        |
| Mail                                 | Provider and sender are faked. Contract tests run the real Gmail and Outlook clients against a fake vendor HTTP API |
| LinkedIn, cloud drives               | Our code is real, the vendor's HTTP API is faked                                                                    |

Because the queue is faked, API tests stop when the job is queued. Worker tests start there and call
the job handler directly. No test needs Redis.

## CI

CI skips drafts and only runs the jobs a change affects. See [`ci.yml`](../../.github/workflows/ci.yml).

| Job               | Runs                                                 |
| ----------------- | ---------------------------------------------------- |
| `build-and-check` | Unit tests of `web`, `editor`, `mail` and `workflow` |
| `api-tests`       | API and worker suites, one after the other           |
| `e2e-tests`       | Playwright against a production build of the web app |
