# Issue template

Leave out a section that has nothing to say. Short sentences, no em-dashes.

```markdown
## Problem

<What goes wrong or is missing, for whom, and when. For a bug: "Read in the code, not reproduced." or how it was reproduced.>

## Cause

<Bugs only. Function and file, and what it does wrong.>

## Proposal

<The direction, not the full design. For a bug only when the fix isn't obvious from the cause. A bigger feature needs a PRD, see the spec-writing skill.>

## To decide

- <Open question for the developer>

## Assessment

- **What:** <affected part, and which apps use it>
- **Who:** <group and condition>. <Many or Few>.
- **Harm:** <Severe, Moderate or Mild>. <What happens, and the workaround if there is one>.
- **Risk:** <what could get worse later, or "none known">
- **Legal:** <"none known", or the law and "to be confirmed">
- **Priority:** <priority>. <One sentence of reason>.

## Acceptance criteria

<Only when no PRD follows, such as for a bug or a small task. Format: see the spec-writing skill.>

- Given <state>, when <action>, then <what the user sees or the API returns>.

## Related

<#N and why it matters here>
```

## The assessment

- **Third line:** `Harm` when something goes wrong today, `Benefit` for something new, `Cost of waiting` for internal work.
  Choose by what the issue describes. If the type doesn't fit that, correct the type: something that fails today
  is a Bug, even when it still has to be verified.
- **One word for the harm.** Never "mild to moderate".
- **Risk or legal changed the priority?** Say so in the last line: "Medium, raised from Low by the risk."
- The example in `issue-priorities.mdx` also has the lines Description, Cause and Starting level. Here the
  first two are sections of the issue, and the last line covers the third.

## Examples (invented)

**Benefit**

- **What:** the task board (web).
- **Who:** users with more tasks than fit on the screen. Few.
- **Benefit:** they find a task faster. No request recorded yet.
- **Risk:** none known.
- **Legal:** none known.
- **Priority:** Low. The need is not proven.

**Cost of waiting**

- **What:** the date format in API responses.
- **Who:** API clients. Many.
- **Cost of waiting:** every new client relies on the old format.
- **Risk:** the later the change, the more clients break.
- **Legal:** none known.
- **Priority:** Medium. Waiting makes it more expensive.
