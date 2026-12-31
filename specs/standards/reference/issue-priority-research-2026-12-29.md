---
type: reference
---

# How to prioritise issues (research, 2026-12-29)

Reference doc, not a PRD. Question: which aspects decide the priority of a GitHub issue?
Outcome: the public page [Issue priorities](../../../apps/docs/src/content/docs/contributing/issue-priorities.mdx).

## Starting point

- The organization's `Priority` field has four options (Urgent, High, Medium, Low) without descriptions.
- An `Effort` field (High, Medium, Low) exists next to it.
- 36 of 142 open issues had a priority. Every open issue from #198 on had none.

## What others do

| Source                        | Approach                                                                                                                                                                   |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Linear, planning][1]         | High is "must do", Medium "should do", Low "nice to have". Bugs are ranked by severity, feature requests through planning.                                                 |
| [Kubernetes, issue triage][2] | Levels say when work happens, from `critical-urgent` to `backlog`. No label means not reviewed yet. `awaiting-more-evidence` parks ideas without enough support.           |
| [Crosscheck, bug triage][3]   | Severity is a technical judgement, priority a business one. A workaround lowers the severity. Bugs with a security or regulatory obligation get one of the top two levels. |
| [Plane, severity/priority][4] | Two separate fields. Triage weighs customer impact, reach, a workaround and how critical the affected path is.                                                             |
| [Intercom, RICE][5]           | Scores reach, impact, confidence and effort. Dependencies may overrule the score.                                                                                          |
| [Calade, WSJF][6]             | Cost of delay divided by duration. Limits it names: wrong estimates distort the order, large backlogs take a lot of effort to score, big strategic work is neglected.      |

Sources 3, 4 and 6 are vendor or consultancy pages: common practice, not evidence. GitLab's handbook was tried, but
its definitions could not be read.

## What we took

- **Four levels that say when** (1, 2). The existing field stays as it is.
- **Empty means not triaged** (2), so a missing priority is visible instead of looking like Low.
- **A different question per issue type** (1). Severity fits a bug, but says nothing about a feature.
- **Reach and workarounds** for bugs (3, 4). There is no telemetry, so reach is judged by the condition (default setup
  or special case), not by a count. Outsiders without an account, such as mail senders, are a group of their own.
- **Affected parts** (apps, packages, data, infrastructure, ...) as a separate question. They help to find who is
  affected, but don't set the level. A dependency alert counts by whether the affected code runs, not by its label.
- **A minimum of High** for security, privacy, data loss and wrong charges.
  Source 3 has such a minimum for security and compliance. Data loss and wrong charges are our addition.
- **Confidence** for features (5). An idea without evidence of need starts at Low.
- **Cost of waiting** for tasks (6), without the formula.

## Three steps for every issue

Added by the maintainer after the research: impact analysis, risk and legal.

1. **Impact** gives the starting level. The questions per issue type are the detail of this step.
2. **Risk** (likelihood and damage) can raise it. The sources above mostly rate harm that already happens. Without
   this step, a rare but severe failure stays at Low until it occurs.
3. **Legal** sets a minimum: High for a duty that is broken today, Medium for a deadline ahead. The issue must name
   the law or license, so "legal" can't become a shortcut to High. With self-hosting, many duties fall on the
   operator. An issue counts when RAGNA Studio prevents operators from meeting them.

Each issue records its impact analysis in two or three lines. Exploitable security problems are the exception: their
reasoning stays in the private advisory process.

## Trial on nine bugs

Before the rules were final, they were applied to #408, #417, #482, #514, #529, #530, #588, #650 and #689. Changes that
came out of it:

- Few or many counts among the users of the feature. Otherwise every email bug is "few", because a mailbox is optional.
- The minimum of High lists the kinds of harm. "Privacy" and "loses data" were read differently from bug to bug.
- That minimum drops to Medium when the harm needs a rare failure (#530).
- Mild also covers harm that users don't notice (#588, #689). Moderate covers a feature that fails but isn't core (#529).
- Risk raises the level by one. An unconfirmed legal duty doesn't raise it yet.

## Compared with Automotive SPICE 4.0

Read in the official [process assessment model][7]. It says what to do, not which level an issue gets.

| Base practice | What it asks for                                                                                                              | Here                                                              |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| SUP.9.BP2     | Determine cause (including common causes) and impact of a problem, then categorize it.                                        | Step 1, including a shared cause.                                 |
| SUP.9.BP3     | Authorize immediate action for an urgent problem.                                                                             | Only the maintainer sets Urgent.                                  |
| SUP.9.BP4     | Alert other affected parties when the impact on them is high.                                                                 | Release notes of the fix, or a security advisory.                 |
| SUP.9.BP7     | Analyze problem data for trends.                                                                                              | Left out: too much process for one maintainer.                    |
| SUP.10.BP2    | Assess change requests: affected work products, dependencies, impact. Example criteria: resources, schedule, risks, benefits. | Step 1 names affected parts and dependent issues. Risk is step 2. |
| SUP.10.BP3    | Prioritize and approve based on the analysis and available resources.                                                         | The maintainer decides.                                           |
| MAN.5.BP3     | Determine probability and severity of undesirable events.                                                                     | Step 2.                                                           |
| MAN.5.BP4     | Accept, mitigate, avoid or share each risk.                                                                                   | Only a deliberately accepted risk is recorded, with its reason.   |
| MAN.5.BP6     | Re-evaluate risks regularly.                                                                                                  | Weekly review.                                                    |

## What we left out

- **RICE and WSJF scores.** There is little usage data, so the numbers would mostly be guesses.
- **A separate severity field.** One more field to maintain. Severity is an input to the priority instead.
- **Deadlines per level.** With one maintainer they would be promises nobody can keep.
- **Effort as part of priority.** It has its own field, so a quick win stays visible without looking important.

[1]: https://linear.app/now/continuous-planning-in-linear
[2]: https://www.kubernetes.dev/docs/guide/issue-triage/
[3]: https://crosscheck.cloud/blogs/bug-triage-process-how-to-prioritize-bugs-in-a-sprint/
[4]: https://plane.so/blog/bug-severity-vs-priority-in-testing-key-differences
[5]: https://www.intercom.com/blog/rice-simple-prioritization-for-product-managers/
[6]: https://calade.de/en/glossary/what-is-weighted-shortest-job-first-wsjf
[7]: https://vda-qmc.de/wp-content/uploads/2023/12/Automotive-SPICE-PAM-v40.pdf
