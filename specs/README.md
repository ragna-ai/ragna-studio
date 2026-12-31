# Specs

PRDs and design docs for ragna-studio, one folder per feature area.

## Layout

New specs get one folder per GitHub issue inside their area:

```text
specs/<area>/<issue>-<slug>/prd.md       requirements: stories, acceptance criteria, testing
specs/<area>/<issue>-<slug>/design.md    schema, API, per-package changes (optional)
specs/<area>/<issue>-<slug>/slices.md    build plan for parallel agents (optional)
specs/<area>/reference/                  known issues, reviews, notes without a Status line
specs/decisions/NNNN-<slug>.md           cross-cutting decisions (log since 2026-11-10)
```

Example: `integrations/224-connections/prd.md` for issue #224. Follow-ups
(version 2, change requests, later phases) get a new issue and a new folder. Specs written before
2026-10-29 keep their old paths.

## Writing a spec

Start a new PRD from the template in the spec-writing skill
([`.agents/skills/spec-writing/`](../.agents/skills/spec-writing/SKILL.md)). It covers the layout
above, user stories, Given/When/Then acceptance criteria, the testing table, the length budget and
when to record a decision. The research behind it is in
[spec-writing/reference/assessment-2026-10-29.md](./spec-writing/reference/assessment-2026-10-29.md).

## Status convention

Every PRD/design doc that tracks a build carries a `Status: ...` line right
under its H1 (plain or bold, blockquote or not — the generator handles
either). The line must lead with one of these six values:

| Status        | Meaning                                   |
| ------------- | ----------------------------------------- |
| `proposed`    | Written up, not yet agreed.               |
| `decided`     | Design agreed, not built yet.             |
| `in-progress` | Actively being built.                     |
| `implemented` | Shipped, merged to main.                  |
| `deferred`    | Decided not to build now; no active plan. |
| `superseded`  | Replaced by a newer doc (link to it).     |

Free text after the status word is fine (date, PR #, deviations, what's
left) — the generator keeps only the first sentence for the index.

Reference material without a build lifecycle (known-issues logs, strategy
notes that aren't PRDs, reviews, checklists) doesn't need a Status line;
`specs:index` only picks up docs that have one.

Run `pnpm specs:index` after adding or changing a Status line to regenerate
[INDEX.md](./INDEX.md).

## Spec formats

Each spec names the format it was written in, under its Status line: `Spec format: v1` or `v2`,
linked to this section. This is about how the spec is written, not whether it still holds: that is
the Status line.

| Format | Used             | How to recognise it                                                                                                         |
| ------ | ---------------- | --------------------------------------------------------------------------------------------------------------------------- |
| v1     | until 2026-10-28 | Free-form. No user stories or testable acceptance criteria.                                                                 |
| v2     | since 2026-10-29 | User stories (`US-1`) with Given/When/Then criteria. See the [spec-writing skill](../.agents/skills/spec-writing/SKILL.md). |

- Don't copy the structure of a v1 spec. Start from the v2 template.
- Don't convert a v1 spec that is already built. It stays as a record.
- Rewrite a v1 spec in v2 before building it.
- Only `prd.md` carries the line in an issue folder. `design.md` and `slices.md` belong to their PRD.
  Reference docs don't carry it.

## Product overview

[overview.md](./overview.md) is a hand-curated map of the product surface,
grouped by feature area, for fast context-loading rather than build
tracking. When a PRD's Status flips to `implemented`, add or update its
entry there too.
