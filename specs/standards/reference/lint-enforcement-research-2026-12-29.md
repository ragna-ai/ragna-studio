# Which rules a linter should enforce (research, 2026-12-29)

Reference doc, not a PRD. Question: which rules from `AGENTS.md` and the skills should a check enforce, and what are
the best practices for doing that?

## Conclusions

1. **Automate the rules that get broken.** A rule nobody breaks is served well enough by prose. Exception: a rule
   whose breach only shows at runtime, such as a table missing from `relations.ts`.
2. **Shorten the prose, don't delete it.** Prose prevents the mistake, the check catches what slips through.
3. **The message is the instruction.** It names the replacement, because agents read it when they break the rule.
4. **Errors only.** Oxlint reports its `correctness` rules as warnings by default and exits with 0. We set them to
   `error` and deny warnings.
5. **No noisy rules.** A check that fails the build must be right nearly every time.
6. **Custom rules have tests**, and stay few: oxlint's JS plugins are in alpha.
7. **Exceptions carry a reason.** Folder-wide ones live in `.oxlintrc.json`. Unused disable comments fail.

## Where each kind of rule goes

| Kind                                                                 | Enforced by                                    |
| -------------------------------------------------------------------- | ---------------------------------------------- |
| Script code: `any`, `!`, `process.env`, imports, nested `await`      | oxlint, built-in rules first                   |
| Vue templates: `NuxtLink`, raw `<button>`, index keys, inline styles | not enforced yet; oxlint only sees `<script>`  |
| Facts across files: tables in `relations.ts`, the `AGENTS.md` map    | a test or a `scripts/check-*.mjs`              |
| Agent behaviour: docker, `db:push --force`, PRs that aren't drafts   | Claude Code hooks; other agents need the prose |
| Judgement: naming, DRY, YAGNI, design, glossary terms                | prose and review                               |

Left out on purpose:

- **N+1 queries.** `no-await-in-loop` gave 79 findings and `Promise.all(x.map())` 33. Many looked bounded.
- **Oxlint's `suspicious` category.** 375 findings, mostly style.
- **`useI18n()` in callbacks and the RAGNA spelling.** No violations found.

## Anthony Fu's config, compared

Read in the source of [`@antfu/eslint-config`](https://github.com/antfu/eslint-config) 11.0.0 and tried on `apps` (without
docs) and `packages` with oxlint. Counts are findings outside tests.

- **The config itself doesn't fit.** It needs ESLint and brings its own formatting rules, while we use oxlint and oxfmt.
- **Its core rules do, so we adopted them.** Oxlint has most of them built in, and our code nearly followed them
  already. The counts are from before the fixes. No findings:
  `eqeqeq`, `array-callback-return`, `no-self-compare`, `no-template-curly-in-string`, `object-shorthand`,
  `import/no-mutable-exports`, `unicorn/prefer-node-protocol`, `no-focused-tests`. Few: `import/no-duplicates` (5),
  `no-useless-return` (2), `prefer-template` (2), `prefer-const` (1), `typescript/consistent-type-imports` (1),
  `no-console` except `warn` and `error` (11).
- **Left out as style:** `import/consistent-type-specifier-style` (332), `typescript/method-signature-style` (61),
  `typescript/consistent-type-definitions` (60).
- **It turns off `no-explicit-any` and `no-non-null-assertion`.** We keep both, because our house rules ban them.

His opt-in anti-slop rules come from [`eslint-plugin-slop`](https://github.com/antfu/eslint-plugin-slop) (MIT, 0.1.3).
Oxlint loads it as a JS plugin.

| Rule                         | Findings | House rule it covers                             | Verdict                                    |
| ---------------------------- | -------- | ------------------------------------------------ | ------------------------------------------ |
| `no-chained-type-assertions` | 3        | no casts to get past a type error                | use                                        |
| `no-em-dash`                 | 27       | none in this repo                                | optional; doesn't reach Markdown in oxlint |
| `max-comment-length`         | 130      | clean-code 9: one-line comments                  | use after a cleanup, limit is 50 words     |
| `prefer-jsdoc`               | 486      | none: position doesn't show who a comment is for | tried in #744, removed on 2026-12-30       |
| `no-trivial-functions`       | 12       | clean-code 5                                     | skip: it misses calls from Vue templates   |
| `no-trivial-type-aliases`    | 2        | none                                             | skip: it flags aliases that name a concept |

The plugin is young, has one maintainer and lists ESLint 10 as a peer dependency. It passed the dependency-choice
checks on 2026-12-29: it only needs `diff` (BSD-3-Clause) and never imports ESLint, so `pnpm-workspace.yaml` marks that peer as optional. Its mode that only checks recent changes needs git history, so it would check whole files in a
shallow CI checkout.

## Still open

Counts are from 2026-12-29, without tests.

- #740: `max-comment-length` with 50 words. `no-chained-type-assertions` is on. `prefer-jsdoc` was on for a day: it turned
  notes for editors into hover text for callers. Who a comment is for is judgement, so it stays prose (clean-code).
- #166 and #736: custom rules for nested `await` (about 34) and inline object return types (about 20).
- #737: ESLint with `eslint-plugin-vue`, for templates only.
- #738: `PreToolUse` hooks for the agent behaviour above.
- #739: type-aware rules such as `no-floating-promises`, tried on `apps/api` and `apps/worker` first. They need an extra
  package and TypeScript 7 config rules; the repo is on 6.0.3.

## Sources and what they say

- **[Claude Code, best practices](https://code.claude.com/docs/en/best-practices)**: `CLAUDE.md` is for guidelines, and
  Claude may decide one doesn't apply. Rules without exceptions belong in hooks, deny rules or managed settings. Keep
  that set small.
- **[OpenAI, harness engineering](https://openai.com/index/harness-engineering/)**: "When documentation falls short, we
  promote the rule into code." Custom lint messages carry the fix. One team's experience, not a measured result.
- **[Evaluating AGENTS.md](https://arxiv.org/abs/2602.11988)**: context files generally didn't raise task success and
  cost over 20% more. Agents followed the instructions. The files help with non-standard practices.
- **[Six ways to give an agent API rules](https://blog.russel.fr/blog/enforcing-guidelines-with-coding-agents/)**: clear
  prose fixed four of five rules. The linter alone fully fixed the fifth and did nothing for rules it couldn't check.
  Nine runs per approach.
- **[Tricorder, Google](https://static.googleusercontent.com/media/research.google.com/en//pubs/archive/43322.pdf)**:
  build warnings tend to go unread. Review checks may have at most 10% findings that developers don't act on, checks
  that break the build almost none. Read as a search summary.
- **[Oxlint configuration](https://oxc.rs/docs/guide/usage/linter/config.html)**: consider `correctness` as `error`.
  Setting `plugins` replaces the default set.
- **[Oxlint JS plugins](https://oxc.rs/docs/guide/usage/linter/js-plugins.html)**: alpha, no custom parsers, so no Vue
  templates.
- **[Writing oxlint plugins](https://oxc.rs/docs/guide/usage/linter/writing-js-plugins.html)**: test rules with
  `RuleTester`, with valid and invalid cases.
- **[Oxlint type-aware linting](https://oxc.rs/docs/guide/usage/linter/type-aware.html)**: needs a separate backend
  package and follows TypeScript 7's config rules.
- **[ESLint rule configuration](https://eslint.org/docs/latest/use/configure/rules)**: `error` for what CI enforces, a
  reason after `--` in disable comments.
- **[ESLint bulk suppressions](https://eslint.org/docs/latest/use/suppressions)**: a baseline for old violations. Oxlint
  1.98 lists no such flag, so a PR that adds a rule fixes or exempts what it finds.
