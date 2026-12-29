---
name: issue-writing
description: "Creates, assesses, prioritises and cleans up GitHub issues in this repo: duplicate check, issue text, assessment (impact, risk, legal) and the Priority field. Use when filing an issue, ticket or follow-up, when asked which priority something has, to triage or reassess an issue, or for the weekly review. For picking up an issue and building it, use issue-workflow."
---

Read [`issue-priorities.mdx`](../../../apps/docs/src/content/docs/contributing/issue-priorities.mdx) completely before every
assessment. It defines the priorities and the three steps, and it wins where this skill differs. The "maintainer" there is
the developer here.

Issues, comments and PRs are public. The next session knows nothing about this conversation, so an issue has to stand on
its own.

## Who decides

| Decision                                                         | Who                           |
| ---------------------------------------------------------------- | ----------------------------- |
| Low, Medium, and High for a bug that clearly meets the rules     | The agent, then it reports it |
| Correcting the type, the title or a wrong claim in an issue      | The agent, then it reports it |
| Urgent, and High for a feature or task                           | The developer                 |
| Whether a legal duty applies                                     | The developer                 |
| Closing an issue, or changing a priority the developer chose     | The developer                 |

Nothing shows who set a priority. If the text and comments don't tell, ask before changing it.

Worker agents never file or change issues. They report findings to the lead.

## Commands

Run from the repo root. The steps below shorten the path of the script to `priority.mjs`.

```bash
node .agents/skills/issue-writing/scripts/priority.mjs set <N> <priority>    # sets the Priority field and reads it back
node .agents/skills/issue-writing/scripts/priority.mjs check <N>             # type, area label, priority, assessment: exits 1 and lists what is missing
node .agents/skills/issue-writing/scripts/priority.mjs list <priority|none>  # open issues with that priority
node .agents/skills/issue-writing/scripts/priority.mjs review                # five lists of open issues for the weekly review, changes nothing
gh issue view <N> --json title,body,comments,labels,issueType,parent,subIssues   # not --comments: piped, it hides the body
```

`gh issue edit <N> --body-file <file>` replaces the whole text. Read the current text first and send all of it.

## Security first

This applies to everything below, also to a problem you find while you assess another issue. Could it let somebody reach
data or actions they shouldn't? Then write nothing public: no issue, comment, PR or commit message. Check the claim in the
code, tell the developer what you found and propose a private advisory (`SECURITY.md`). Create the advisory only when the
developer asks, and never an issue for it.

## Create an issue

1. **Look for duplicates**, closed ones too: `gh issue list --state all --search "<words>"`. The search needs every word to
   match, so use two words, the thing and the action ("workspace rename"), and try several pairs.
   - An issue for the same problem exists: add the new facts to its text, no new issue.
   - An open issue collects several small points of this kind: add yours to its list. File a sub-issue only when it should
     be fixed on its own.
2. **Check the claim in the code.** Name the function and file in the issue. Write "Read in the code, not reproduced"
   unless a test or a run proved it. If the code contradicts the claim, don't file it: show the developer what you found
   and ask how they saw it.
3. **Write and assess it** with [issue-template.md](./issue-template.md), in the words of `specs/glossary.md`. The title says
   what is wrong or wanted, not how to fix it.
4. **Create it:** `gh issue create --type <Bug|Task|Feature|Epic> --label <area> --title "..." --body-file <file>`, with
   `--parent <N>` for a sub-issue. Areas are the labels described as "Area: ..." in `gh label list`. Add `needs-decision`
   when the developer has to decide before work can start.
5. **Set the priority** with `priority.mjs set <N> <priority>`, then run `priority.mjs check <N>`. Fix what it lists and
   run it again until it prints `OK`.

## Assess an issue

1. Read the text, the comments, the parent and the linked issues. **Never judge by the title.**
2. Check every claim in the issue against today's code: the cause, the file names, what already exists. Files move, half
   of it gets built, the cause was a guess. Check a claim about a vendor's API in the vendor's docs. Assess what is true
   now.
3. For a bug, trace in the code what happens after the failure: is it retried, does a cron job queue it again, is data
   lost? This is where a harmless bug turns out to be a bad one.
4. Decide the priority with the three steps in `issue-priorities.mdx`: Impact, Risk and Legal. Never invent user numbers.
5. Compare the result with two or three issues of the same priority, from `priority.mjs list <priority>`. If this issue
   clearly matters more or less than those, check your assessment again. If one of the others looks wrong, tell the
   developer.
6. Add the assessment to the issue text, in the format of [issue-template.md](./issue-template.md). If other parts of the
   text are wrong too, correct them as described in "Clean up". Add the label `needs-decision` when the developer has to
   decide before work can start. If the priority changed, run `priority.mjs set <N> <priority>`. Then run
   `priority.mjs check <N>` until it prints `OK`.
7. Found another problem on the way? If it is a security problem, follow "Security first". Otherwise propose it to the
   developer as its own issue. Don't widen this one.

Every new issue gets a written assessment, and so does every issue above Low. An older Low issue gets one when it is
assessed again or picked up.

## Clean up

- **Outdated text:** correct the issue text itself, not in a comment, and end it with "Updated on <date>: <what changed>".
  Keep what is still true.
- **Several issues with the same cause:** create one issue for the cause, or pick the existing one that describes it. List
  the others in its "Related" section. They stay open until the cause is fixed.
- **The code already does what the issue asks, or all sub-issues of an epic are closed:** propose to the developer to close
  it.

## Weekly review

1. Run `priority.mjs review`. It prints open issues in five lists: "Without a priority", "Urgent and High", "Open risks",
   "Legal duty to be confirmed" and "Above Low without an assessment".
2. Assess every issue in the first and the last list, as described in "Assess an issue".
3. Under "Urgent and High", open the code that each issue names and check that the problem still exists.
4. Under "Open risks", read the risk printed below each title. Assess an issue again only when an issue it links to was
   closed, or the code it names changed, in the last week.
5. Correct outdated texts as described in "Clean up".
6. Tell the developer which priorities you set or changed, which texts you corrected, and which legal questions they have
   to answer.

## Report

After creating or assessing an issue, give the developer the link, the priority with one sentence of reason, and anything
only they can decide.
