# CI/CD with GitHub Actions (PRD)

> **Status: implemented** (2026-09-27, phase 1 and 2). Phase 3 deferred.
> First release `v0.3.0` built and deployed; the cleanup dry run kept the
> attestation children as expected, so `dry-run` was removed.
> Registry layer cache added 2026-10-08 (PR #78); verify on the first two
> tags after merge.

Spec format: [v1](../README.md#spec-formats)

The repo has no `.github/` folder. Nothing checks a PR before merge, and
Docker images are built and pushed by hand via `scripts/build-*.sh`
(`ghcr.io/ragna-ai/ragna-studio-*:latest`). At the time, deploy was
manual. Production deploys are now handled outside this repo.

## Goals

- **Phase 1 (v1): CI.** Every PR and every push to `main` runs install,
  lint, type-check, and build. A red check blocks the merge.
- **Phase 2: release images.** Pushing a version tag (`v1.2.0`) builds the
  five images and pushes them to GHCR with semver tags.
- **Phase 2: image cleanup.** Old image versions are deleted automatically,
  so GHCR doesn't pile up.
- Stay inside the free tier while the repo is private.

## Non-goals

- **Auto-deploy.** Production deploys are handled outside this repo. No SSH
  keys or server secrets in GitHub.
- **API tests in CI** (`pnpm test:api`). Deferred to phase 3, see
  "API tests" below. Cost is not the blocker.
- **Multi-arch images.** Production runs `linux/amd64` only. `arm64`
  stays a local build (`--platform=mac`).
- gitleaks. Secret scanning with push protection covers it.
- Turbo remote cache (Vercel). The GitHub Actions cache is enough.

## Cost research (2026-09-27)

The `ragna-ai` org is on **GitHub Free**; `ragna-studio` is **private**.

### GitHub Actions minutes

- Private repos on Free: **2,000 Linux minutes/month**, no rollover.
  Public repos: standard runners are **free and unlimited**.
- Overage: **$0.006/min** for Linux 2-core (price cut on 2026-01-01).
  Spending limit defaults to $0 on Free, so jobs stop instead of billing.
- Cache: **10 GB per repo**, separate from artifacts (500 MB).
- The planned $0.002/min fee for self-hosted runners was postponed
  indefinitely. Not relevant here: we use GitHub-hosted runners.

### GHCR storage

- "Container image storage and bandwidth for the Container registry is
  **currently free**", including private images. GitHub promises at least
  one month's notice before this changes.
- Pulls from inside GitHub Actions never count toward transfer.
- The 500 MB / 1 GB quota on Free applies to npm/Maven/etc., **not** to
  container images.

### Estimate

Volume over the last 30 days: 84 commits across all branches, 8 merges to
`main`.

| Workflow                 | Runs/month | Minutes/run                   | Minutes/month     |
| ------------------------ | ---------- | ----------------------------- | ----------------- |
| CI (phase 1)             | ~60 to 90  | ~6 (estimate)                 | ~360 to 540       |
| API tests (phase 3)      | ~60 to 90  | ~5 (estimate)                 | ~300 to 450       |
| Release images (phase 2) | ~2 to 4    | ~20 (5 parallel jobs, summed) | ~40 to 80         |
| Cleanup (phase 2)        | ~4         | <1                            | ~4                |
| **Total, all phases**    |            |                               | **~700 to 1,100** |

All three phases fit into 2,000 minutes, even with a margin. The per-run
numbers are estimates; the first real CI runs replace them.

## Phase 1: CI workflow

`.github/workflows/ci.yml`

- **Triggers:** `pull_request` only. (Originally also `push` to `main`;
  dropped 2026-09-29, see [api-tests-prd.md](./api-tests-prd.md#required-checks).)
- **Docs-only changes:** originally skipped via `paths-ignore`. Since
  2026-09-29 skipped per job (a `changes` job gates `build-and-check` and `api-tests`),
  because a skipped workflow leaves required checks pending.
  16 of 74 non-merge commits in the last 30 days touched only docs.
- **Concurrency:** one group per branch/PR with `cancel-in-progress: true`,
  so a new push cancels the outdated run.
- **Steps**, one job on `ubuntu-latest`:
  1. `actions/checkout`
  2. `pnpm/action-setup` (reads `packageManager` from `package.json`)
  3. `actions/setup-node` with Node 24 and `cache: pnpm`
  4. `pnpm install --frozen-lockfile`
  5. Restore/save `.turbo` via `actions/cache`
  6. `pnpm lint`, `pnpm check-types`, `pnpm build`, `pnpm format --check`
     (oxfmt; vendor skills and the generated `specs/INDEX.md` are excluded
     via `ignorePatterns` in the root `.oxfmtrc.json`; `apps/web` has its own
     config, which doesn't inherit them)
- **Job name:** `build-and-check` (renamed from `ci` on 2026-10-08, since it
  builds as well). The required check in the ruleset was renamed with it.
- **Web type-check** runs again since 2026-10-08. It was excluded because
  `nuxt typecheck` took over 4 minutes: 265 s of that was one
  `useForwardPropsEmits(props, emits)` call over Vue Flow's `FlowEmits` in
  `components/ai-elements/canvas/Canvas.vue`. Passing the emit through
  `unknown` skips that comparison; the web check now takes about 13 s.
- **Permissions:** `contents: read` only.
- **Branch protection:** require the `build-and-check` check on `main`. Set by hand in
  the GitHub settings; not part of the repo.
- **README:** add the CI status badge.

## Phase 2: release images

`.github/workflows/release.yml`

- **Trigger:** `push` of tags matching `v*.*.*`. No builds on branch
  pushes.
- **Matrix** over the five images (`backend`, `frontend`, `worker`,
  `webbrowser`, `migrate`), each with its Dockerfile path. Jobs run in
  parallel.
- **Actions:** `docker/login-action` (with `GITHUB_TOKEN`),
  `docker/setup-buildx-action`, `docker/metadata-action`,
  `docker/build-push-action`.
- **Tags** from `metadata-action`: `1.2.0`, `1.2`, and `latest`.
  `docker/docker-compose.yml` keeps pulling `:latest`, so deploy is unchanged.
- **Registry layer cache** (2026-10-08). Each image and platform has one
  cache tag in GHCR, `buildcache-<platform-slug>` (for example
  `ragna-studio-backend:buildcache-linux-arm64`), written with `mode=max`
  and overwritten on every release. Unlike the `gha` cache it is not
  ref-scoped, so a release reads the previous release's cache. With
  `turbo prune` in the Dockerfiles, an image whose packages didn't change
  rebuilds from cache. The first release after a cache change is cold.
  - **Why not `type=gha`:** it was removed on 2026-09-28 (PR #43). GHA cache
    is scoped per ref, tags are one-shot, so every release wrote ~2.5 GB of
    blobs that could never be read back (9.6 GB of the 10 GB allowance).
  - **`pull: true`** fetches base images on every build. A new
    `node:24-slim` or `oven/bun:debian` misses the cache instead of
    reusing stale layers.
  - **Cleanup:** `ghcr-cleanup.yml` excludes `buildcache-*`, so
    `keep-n-tagged` never deletes the cache.
  - The frontend bakes `APP_VERSION` into its bundle, so its build step
    reruns on every release by design.
- **Permissions:** `contents: read`, `packages: write`.
- **GitHub Release:** after all images are built, a `github-release` job runs
  `gh release create <tag> --generate-notes` (notes from merged PR titles
  since the previous release). Needs `contents: write`.

### Versioning

- **The git tag is the only version.** Release with
  `git tag v0.3.0 && git push origin v0.3.0`. First tag: `v0.3.0`.
- **SemVer for the whole app:** MAJOR for breaks that need manual steps
  (DB, API, config), MINOR for features, PATCH for fixes.
- **`package.json` versions are not maintained.** All packages are
  `private` and linked via `workspace:*`, so their `version` fields are
  never read.
- **The frontend shows the version** in the help menu: `release.yml` passes
  it as build arg `APP_VERSION`, which `apps/web/Dockerfile` exposes as
  `VITE_APP_VERSION`. Local builds and `pnpm dev` show `dev`.

### Build scripts

Keep `scripts/build-*.sh` for local builds (arm64 on the Mac, quick
one-off pushes). **Don't call them from the workflow:**

- They hardcode `:latest` and run plain `docker build`, without buildx
  cache export, semver tags, or OCI labels.
- The docker actions give all three with a few lines of config.
- Rewriting the scripts to fit CI would make local use more complex for no
  local benefit.

The trade-off: the image-name-to-Dockerfile mapping exists twice, in the
scripts and in the workflow matrix. It's five lines and rarely changes.

## Phase 2: image cleanup

GHCR has **no built-in retention policy**. Every pushed version stays
until deleted.

`.github/workflows/ghcr-cleanup.yml`

- **Triggers:** weekly `schedule`, `workflow_dispatch`, and at the end of
  `release.yml`.
- **Action:** `dataaxiom/ghcr-cleanup-action`.
  - Keep `latest` and the **5 newest** tagged versions per image
    (rollback window).
  - Never touch `buildcache-*`, the release workflow's layer cache.
    `exclude-tags` takes priority over `keep-n-tagged`.
  - Delete untagged versions and orphans.
  - Loop over the five package names.
- **Why not `actions/delete-package-versions`:** `build-push-action`
  attaches provenance attestations by default, so even an amd64-only image
  is stored as an index with child manifests. A plain "delete untagged"
  removes those children and breaks `docker pull` of tagged images.
  `dataaxiom` and `snok/container-retention-policy` resolve the manifest
  tree first; `dataaxiom` is simpler to configure.
- **Rollout:** first run with `dry-run: true`, check the log, then switch
  it off.
- **Permissions:** `packages: write`.

## Action pinning (2026-09-27)

- **Third-party actions are pinned to a commit SHA** with the version as a
  comment: `pnpm/action-setup` and `dataaxiom/ghcr-cleanup-action`. A moved
  tag can't swap in different code; this matters most for the cleanup
  action, which has `packages: write`.
- **`actions/*` and `docker/*` stay on major tags** (GitHub and a verified
  publisher).
- **Update:** every action, `actions/*` and `docker/*` included,
  is now pinned to a commit SHA. Renovate keeps the pins current (see below).

## Dependency updates (2026-10-21)

Renovate opens version bump PRs; config in `.github/renovate.json5`. It runs
as the Mend-hosted GitHub app. Dependabot keeps alerts and security update
PRs, set by the enforced org security configuration.

- **Weekly batch** on Monday morning (Europe/Berlin): one draft PR with all
  minor and patch bumps, plus small groups for packages that move together
  (AI SDK, better-auth, Nuxt modules, tiptap, oxc, actions, Docker images).
  Weekly lockfile maintenance re-resolves transitive packages within their
  ranges, which fixes most transitive alerts.
- **Majors:** Renovate opens no npm majors and has no Dependency Dashboard
  issue (off since 2026-10-30). Run `pnpm pkg:update` to pick majors by hand.
  Majors of the Postgres and Redis images are off: a Postgres major needs a
  data migration. Majors of the Node image are off too: a Node major moves
  the Dockerfiles, CI and `engines` together, by hand.
- **Security fixes:** Dependabot security updates open the fix PRs (grouped
  per manifest directory). They aren't drafts, Dependabot can't open those.
  Renovate's `vulnerabilityAlerts` is off to avoid a second PR per alert. A
  fix PR that conflicts with a Renovate PR is rebased by its bot.
- **Cooldown:** new releases wait 3 days. Renovate doesn't read pnpm's
  settings, so the value is set in both `.github/renovate.json5` and
  `pnpm-workspace.yaml` (`minimumReleaseAge: 4320`). pnpm also rejects
  younger entries in the lockfile. An urgent fix gets its exact version in
  `minimumReleaseAgeExclude`, never a name pattern.
- **Bumped by hand:** `nuxt` (via `nuxt upgrade`), Node, TypeScript,
  `@types/node`, drizzle (pinned RC), the pnpm version in `packageManager`,
  `vue-stream-markdown`.
- **No automerge.** Renovate PRs are drafts; every PR passes the required
  checks.

## Phase 3: API tests

Now specced in [api-tests-prd.md](./api-tests-prd.md). Original notes:

Cost fits (see estimate). The work is the setup:

- Service containers for `pgvector/pgvector:0.8.6-pg18-trixie` and
  `redis:8.8.0-alpine3.23`, same images as `docker/docker-compose.yml`.
- `oven-sh/setup-bun`, since `apps/api` tests run with `bun test`.
- `pnpm test:setup` has to run against the service containers, with a CI
  env file instead of the local `.env`.
- Run on PRs to `main` only, not on every branch push.

Write a short follow-up spec when phase 1 and 2 are live.

## To verify during implementation

- `pnpm build` and `check-types` run without a root `.env`
  (`@repo/config` loads it via `dotenv`). If not, add a minimal CI env.
- `RUN --mount=type=cache` in the Dockerfiles doesn't persist across
  GitHub runners. The registry layer cache covers most of it; measure before
  adding `buildkit-cache-dance`.
- `webbrowser` bundles Chromium. Its layers live in the GHCR registry
  cache, not the 10 GB GHA cache, so size only counts against GHCR storage
  (currently free).
- First tag after PR #78: every package gets `buildcache-linux-amd64` and
  `buildcache-linux-arm64`. Second tag: unchanged images show `CACHED`
  steps from `COPY --from=pruner` on.
- GHCR packages are lowercase (`ragna-ai/ragna-studio-backend`); the cleanup
  action needs exact names.
- The existing `:latest` images were pushed by hand. Check they're linked
  to the repo so `GITHUB_TOKEN` can push and delete them. If not, link
  them once in the package settings.

## Decisions (Sven, 2026-09-27)

1. Ship phase 1 and phase 2 together.
2. Docs-only changes (`specs/**`, `*.md`) skip CI. Since 2026-09-29 this is
   done per job, not per workflow, so required checks still report.
3. Cleanup keeps `latest` plus the 5 newest tagged versions per image.

## Sources

- [GitHub Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions)
- [GitHub Packages billing](https://docs.github.com/en/billing/concepts/product-billing/github-packages)
- [Reduced pricing for GitHub-hosted runners (2026-01-01)](https://github.blog/changelog/2026-01-01-reduced-pricing-for-github-hosted-runners-usage/)
- [Self-hosted runner fee postponed](https://www.techzine.eu/news/devops/137396/github-bends-to-criticism-and-delays-paid-self-hosting-of-runners/)
- [actions/delete-package-versions](https://github.com/actions/delete-package-versions)
- [dataaxiom/ghcr-cleanup-action](https://github.com/marketplace/actions/ghcr-io-cleanup-action)
- [snok/container-retention-policy](https://github.com/snok/container-retention-policy)
