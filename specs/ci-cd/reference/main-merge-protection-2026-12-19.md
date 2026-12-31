---
type: reference
---

# Merge protection on `main`: research and decisions (2026-12-19)

Reference doc for the `Protect main` ruleset (GitHub settings, ruleset 24191855). The ruleset lives
in GitHub, not in the repo, so this note records what it holds and why. Earlier decisions:
[api-tests-prd.md](../api-tests-prd.md#required-checks) (required status checks) and
[image-ci-recommendation-2026-11-14.md](./image-ci-recommendation-2026-11-14.md) (the `images` check).

## Ruleset after 2026-12-19

| Rule                   | Setting                                                     | Since                |
| ---------------------- | ----------------------------------------------------------- | -------------------- |
| Deletion, force push   | blocked                                                     | 2026-09              |
| Pull request           | required, 0 approvals                                       | 2026-09              |
| Required status checks | `build-and-check`, `api-tests`, `e2e-tests`, `images`       | `images`: 2026-12-19 |
| Required signatures    | every commit on `main` is signed and verified               | 2026-12-19           |
| Code scanning          | CodeQL, security alerts High or higher, other alerts Errors | 2026-12-19           |
| Bypass                 | repository admin role, through a pull request only          | 2026-09              |

## What triggered it

On #599 (Renovate lockfile refresh) the worker and backend image smoke legs failed: the refresh had
dropped `ioredis` (fixed in #611, backend leg added in #613). Nothing stopped a merge on red, because
`images` was recommended as the one required image check on 2026-11-14 but never added to the
ruleset. While checking the ruleset, two more gaps showed up: no commit was signed, and CodeQL
findings could not block a merge.

## `images` as a required check

The aggregate job in `ci.yml` always reports (`if: always()`), fails only on a failed or cancelled
leg, and passes when every leg was skipped. Draft PRs skip CI and run again on `ready_for_review`,
like the other required checks. So it can be required without hanging a PR. A Docker Hub outage
(seen 2026-12-19 as a 502 on an image pull) then blocks a merge until the failed job is rerun.
Accepted: rare and visible.

## Required signatures

- **State before:** all 56 non-merge, non-bot commits in the last 100 on `main` were unsigned. Git had
  no signing configured. GitHub UI merges and Renovate were already signed.
- **Setup:** SSH signing with the key that authenticates to GitHub (`gpg.format ssh`,
  `commit.gpgsign true`), the same key added on GitHub as a signing key, and a local
  `allowed_signers` file for `git log --show-signature`. Verified on #610: both re-signed commits
  show `verified=true`.
- **Effects:** GitHub checks every commit a PR brings in, not only the merge commit. A machine
  without signing can't get commits into `main`. Unsigned head-branch commits also block a squash
  merge ([GitHub Docs](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets)).
  Fix: rebase with signing on and force-push the branch.

## Code scanning: research

- **Common setting:** security alerts High or higher, other alerts Errors. GitHub's community guide
  names it the starting point, and public repos use it.
- **Only new findings block.** An alert blocks a PR only when its lines are in the PR's diff, so an
  existing backlog doesn't block every change.
- **Blocks while results are missing.** The rule blocks when a required tool's analysis is still
  running or the tool is not configured.
- **Path filters hang PRs.** With advanced setup and `paths` filters, a PR that no CodeQL workflow
  analyses stays blocked forever. GitHub calls it a known limitation (codeql-action#4330).
- **File-less alerts block everything.** Alerts without a file location (OpenSSF Scorecard) blocked
  every PR in another repo, admin merges included.
- **Not covered:** merge queue groups, and Dependabot PRs analysed by default setup.
- **Rollout:** a dry run ("Evaluate" enforcement) is recommended. As far as we know it needs GitHub
  Enterprise, so here the rule is on or off.
- **False positives:** dismiss the alert with a reason. Keep the bypass list small and logged.

## Code scanning: our setup against the pitfalls

| Pitfall                    | Here                                                                                                                                                                            |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Path filters hang PRs      | No. Default setup (actions, javascript-typescript), no path filters. CodeQL ran on PRs touching only `AGENTS.md` (#570), only Dockerfiles (#594), only `renovate.json5` (#614). |
| File-less alerts           | No. CodeQL is the only tool.                                                                                                                                                    |
| Slow analysis holds merges | No. 0 to 1 minute, against about 4 for `api-tests` and `e2e-tests`.                                                                                                             |
| Existing backlog           | None. 10 alerts so far: 8 fixed, 2 dismissed as false positive.                                                                                                                 |

All 10 alerts were rule severity `warning` with security severity `high`. "Errors" alone would have
blocked none of them; the security threshold is the part that matters.

## Decisions

- **Code scanning: CodeQL, High or higher, Errors.** It blocks the findings this repo has actually
  had, and default setup avoids the known hangs. Lost: Medium or higher, or Errors and Warnings, which
  add noise without a past finding to justify it. Revisit if a Medium finding ever matters.
- **Signatures required, not just configured.** Configuration alone drifts per machine; the rule
  makes it a property of `main`. Lost: signing without enforcement, which is what the repo had in
  effect before (nothing signed).
- **Checks matched by name only.** Like the existing three, `images` is not tied to the GitHub
  Actions app. Tying all four to it would stop another app from reporting a check of the same name.
  Not done yet; a separate, small change.

## Sources

- [GitHub Docs: Set code scanning merge protection](https://docs.github.com/en/code-security/code-scanning/managing-your-code-scanning-configuration/set-code-scanning-merge-protection)
- [GitHub Docs: Available rules for rulesets](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets)
- [GitHub Community: GHAS CodeQL Series, Part 3: Blocking Vulnerable Code Merges](https://github.com/orgs/community/discussions/192805)
- [codeql-action#4330: merge protection blocks PRs forever with path filters](https://github.com/github/codeql-action/issues/4330)
- [osrs-tracker-packages#11: PRs without CodeQL analyses stay blocked](https://github.com/osrs-tracker/osrs-tracker-packages/issues/11)
- [crawlutron#2114: ruleset blocks every PR on file-less Scorecard alerts](https://github.com/adambarber/crawlutron/issues/2114)
