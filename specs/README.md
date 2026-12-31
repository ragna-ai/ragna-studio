# Specs

PRDs and design docs for ragna-studio, one folder per feature area.

## Layout

New specs get one folder per GitHub issue inside their area:

```text
specs/<area>/<issue>-<slug>/prd.md       requirements: stories, acceptance criteria, testing
specs/<area>/<issue>-<slug>/design.md    schema, API, per-package changes (optional)
specs/<area>/<issue>-<slug>/slices.md    build plan for parallel agents (optional)
specs/<area>/reference/                  known issues, reviews, notes (type: reference)
specs/decisions/NNNN-<slug>.md           cross-cutting decisions (log since 2026-11-10)
```

Example: `integrations/224-connections/prd.md` for issue #224. Follow-ups
(version 2, change requests, later phases) get a new issue and a new folder. Specs written before
2026-10-29 keep their old paths.

The root holds only docs about the whole product: `overview.md`, `features.md` and `glossary.md`.
Everything else goes into an area folder. Architecture, local setup and toolchain notes go into
`engineering/`.

## Writing a spec

Start a new PRD from the template in the spec-writing skill
([`.agents/skills/spec-writing/`](../.agents/skills/spec-writing/SKILL.md)). It covers the layout
above, user stories, Given/When/Then acceptance criteria, the testing table, the length budget and
when to record a decision. The research behind it is in
[spec-writing/reference/assessment-2026-10-29.md](./spec-writing/reference/assessment-2026-10-29.md).

## Metadata

Every spec starts with YAML frontmatter, because Obsidian shows it as Properties and GitHub as a
table. It covers every `.md` under `specs/` except the `README.md` files and `INDEX.md`.

```markdown
---
type: prd
status: implemented
status_date: 2026-11-23
spec_format: v2
---

# Tasks: agents work assigned tasks (PRD)
```

Frontmatter starts on line 1. Fields are flat, in the order below, without quotes. There are no
issue, PR, area or title fields: the PR tracks the issue, the folder gives the area and the H1 gives
the title. Links stay in the text.

| Field         | Required                                                                        | Value                                                |
| ------------- | ------------------------------------------------------------------------------- | ---------------------------------------------------- |
| `type`        | always                                                                          | `prd`, `design`, `slices`, `decision` or `reference` |
| `status`      | `prd` and `decision`; optional for `design` and `slices`; never for `reference` | one of the six values below                          |
| `status_date` | exactly when `status` is set                                                    | date of the last status change, `YYYY-MM-DD`         |
| `spec_format` | every `prd`; older v1 `slices` docs keep it; not elsewhere                      | `v1` or `v2`                                         |

| Status        | Meaning                                   |
| ------------- | ----------------------------------------- |
| `proposed`    | Written up, not yet agreed.               |
| `decided`     | Design agreed, not built yet.             |
| `in-progress` | Actively being built.                     |
| `implemented` | Shipped, merged to main.                  |
| `deferred`    | Decided not to build now; no active plan. |
| `superseded`  | Replaced by a newer doc (link to it).     |

A `design.md` or `slices.md` without a `status` follows its PRD's status. Notes that explain a status
(PR numbers, deviations, what's left) go in the text under the H1. Reference material without a build
lifecycle (known-issues logs, strategy notes that aren't PRDs, reviews, checklists) has
`type: reference`.

Run `pnpm specs:index` after changing frontmatter to regenerate [INDEX.md](./INDEX.md).
`pnpm specs:check` validates without writing, and CI runs it.

`spec_format` says how the spec is written, not whether it still holds: that is `status`.

| Format | Used             | How to recognise it                                                                                                         |
| ------ | ---------------- | --------------------------------------------------------------------------------------------------------------------------- |
| v1     | until 2026-10-28 | Free-form. No user stories or testable acceptance criteria.                                                                 |
| v2     | since 2026-10-29 | User stories (`US-1`) with Given/When/Then criteria. See the [spec-writing skill](../.agents/skills/spec-writing/SKILL.md). |

- Don't copy the structure of a v1 spec. Start from the v2 template.
- Don't convert a v1 spec that is already built. It stays as a record.
- Rewrite a v1 spec in v2 before building it.

## Product overview

[overview.md](./overview.md) is a hand-curated map of the product surface,
grouped by feature area, for fast context-loading rather than build
tracking. When a PRD's `status` flips to `implemented`, add or update its
entry there too.
