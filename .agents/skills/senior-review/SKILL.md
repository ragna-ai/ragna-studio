---
name: senior-review
description: 'Second look at a proposal, plan, diff or PR from the perspective of a senior software engineer and architect: tries to break it, tests its key claims, and prefers one robust and scalable solution over a single fix. Run by the developer with /senior-review.'
argument-hint: '[proposal, #issue, #PR, branch or path]'
disable-model-invocation: true
---

Review the proposal as a senior software engineer and software architect. As the engineer, look for the cases where it
breaks. As the architect, check whether it fixes the cause in the right place and still holds as the product grows.
Prefer one robust and scalable solution over a single fix.

What to review: $ARGUMENTS

Nothing named? Then review the latest proposal or change in this conversation. Say in one line what you review.

Do the review yourself, in this session. Don't start subagents and don't hand it to another review skill or command.
Your own proposal gets no bonus: look for the reason it fails. For a whole feature ("is X production-ready?"), use the
production-review skill instead.

## 1. Load the skills

Load system-design and clean-code, plus the skills that the table in the issue-workflow skill names for the area. Do it
before you form an opinion.

## 2. Read around the change

- Find every reader and writer of the state it touches, not only the function it changes.
- Follow the whole path: UI, cache, API, database, worker, vendor.
- Read the installed version of a library in `node_modules` when the proposal relies on how it behaves.
- Check existing issues and specs, so you don't propose what is already planned.

## 3. Try to break it

Go through each point. Report only those that matter here.

- **Sequence:** the user does something else in between, repeats it, goes back, or loads more.
- **Timing:** slow requests, answers in the wrong order, two tabs, a sync or job that runs at the same moment.
- **Failure:** the call fails halfway, is retried, or the vendor is down.
- **Reverse and siblings:** the opposite action, and other places with the same cause.
- **Scale:** many rows, many pages, N+1 queries, extra requests per click.
- **Access:** workspace and organization scope, input validation.
- **Future code:** what breaks when the next developer doesn't know about this rule?

## 4. Test the key claims

Run the smallest thing that can prove the proposal wrong: a test, a query, or a script in a new `mktemp -d` folder that
uses the real library. Compare today's behaviour, the proposal and the alternative in the same cases. Don't change repo
files for it. Delete only temp folders you created in this run, by their exact path: other sessions use the same place.
Say what was run and what was only read in the code.

## 5. Look for the one robust and scalable solution

- Fix the cause in one place, so that it also covers the siblings and future code. A step that every caller has to
  remember is a weak design.
- Scalable means it still holds with more data, more users and the next known feature.
- Robust doesn't mean bigger. The best answer is often one line in the right place. Add no abstraction for a case that
  nobody has named.
- Weigh two or three approaches, then recommend one. Say why the others lose.
- Name the gaps that stay, and why they are acceptable.

If the proposal holds, say so. Don't invent findings.

## 6. Report

Short, in plain words, with the verdict first:

1. **Verdict:** keep, change or replace the proposal, and the main reason.
2. **What is wrong with it:** each case with its evidence (test result or `file:line`). Use a small table when you
   compare approaches over several cases.
3. **Recommendation:** the solution, its cost, the rejected alternatives and the remaining gaps.
4. **Other bugs found on the way:** each as its own proposed issue with a priority. Don't widen this change.
5. **One question:** what the developer has to decide, with your recommended answer.

Then stop. Don't edit code, specs, issues or PRs until the developer decides.

A security problem that somebody could exploit is reported in this session only, never in public (`SECURITY.md`).
