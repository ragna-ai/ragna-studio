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

Run from the repo root.

```bash
P=.agents/skills/issue-writing/scripts/priority.mjs
node $P set <N> <priority>    # sets the field and reads it back
node $P check <N>             # type, area label, priority and assessment: exits 1 and lists what is missing
node $P list <priority|none>  # open issues with that priority
node $P review                # the lists for the weekly review
gh issue view <N> --json title,body,comments,labels,issueType,parent,subIssues   # not --comments: piped, it hides the body
```

`gh issue edit <N> --body-file <file>` replaces the whole text. Read the current text first and send all of it.

## Create an issue

1. **Security first.** Could it let somebody reach data or actions they shouldn't? Then write nothing public: no issue,
   comment, PR or commit message. Check the claim in the code, tell the developer what you found and propose a private
   advisory (`SECURITY.md`). Create it only when they ask. The steps below don't apply.
2. **Look for duplicates**, closed ones too: `gh issue list --state all --search "<words>"`. The search needs every word to
   match, so use two words, the thing and the action ("workspace rename"), and try several pairs.
   - Same problem: add the new facts to that issue's text, no new issue.
   - One point of a bundle: add it there. File a sub-issue only when it should be fixed on its own.
3. **Check the claim in the code.** Name the function and file. Write "Read in the code, not reproduced" unless a test or
   a run proved it. If the code contradicts the claim, don't file it: show the developer what you found and ask how they
   saw it.
4. **Write and assess it** with [issue-template.md](./issue-template.md), in the words of `specs/glossary.md`. The title says
   what is wrong or wanted, not how to fix it.
5. **Create it:** `gh issue create --type <Bug|Task|Feature|Epic> --label <area> --title "..." --body-file <file>`, with
   `--parent <N>` for a sub-issue. Areas are the labels described as "Area: ..." in `gh label list`. Add `needs-decision`
   when the developer has to decide before work can start.
6. **Set the priority, then run `check`.** Fix what it lists and run it again until it passes.

## Assess an issue

1. Read the text, the comments, the parent and the linked issues. **Never judge by the title.**
2. Test every premise against today's code, not only the file names. Files move, half of it gets built, the cause was a
   guess. A claim about a vendor's API needs the vendor's docs. Assess what is true now.
3. Follow the failure to its end: a retry, a cron that queues it again, a lost row? This is where a harmless bug turns out
   to be a bad one.
4. Go through the three steps of the page. Never invent user numbers.
5. Compare with two or three issues of the same priority (`list`). Does the order still make sense?
6. Write the assessment into the text, set the priority if it changed, and run `check`.
7. Found another problem on the way? Propose it to the developer as its own issue. Don't widen this one.

Every new issue gets a written assessment, and so does every issue above Low. An older Low issue gets one when it is
assessed again or picked up.

## Clean up

- **Outdated text:** correct it in place and end with "Updated on <date>: <what changed>". Keep what is still true.
- **Same cause:** one issue for the cause, the others linked to it.
- **Done, or an epic with all sub-issues closed:** propose closing it.

## Weekly review

Run `review`. Assess the issues without a priority. For the rest, tell the developer what changed and what they have to
decide.

## Report

Give the developer the link, the priority with one sentence of reason, and anything only they can decide.
