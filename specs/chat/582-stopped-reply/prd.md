# Chat: stopped replies are kept and charged (PRD)

> **Status: implemented** (2026-12-11, PR #584). Issue #582. Builds on #581 (PR #583).

Spec format: [v2](../../README.md#spec-formats)

When a user stops a reply, the text they already read disappears after a reload, and the tokens it
used are never charged. This PRD keeps a stopped reply in the chat, marks it as stopped, and
charges what it used: measured where the provider reported usage, estimated and flagged where it
didn't.

Research and sources are in
[reference/stopped-reply-billing-research-2026-12-11.md](../reference/stopped-reply-billing-research-2026-12-11.md).

## Problem

- The assistant message is saved only when a reply ends normally. A stopped reply is lost; the
  chat shows the user's message as if the agent never answered.
- A stopped reply is never charged, though the provider bills us for its tokens. Stop-and-retry
  gets output for free.
- The AI SDK reports usage only for steps that finished before the stop. The step cut off by the
  stop has no usage.

## Goals

- A stopped reply stays readable, marked as stopped, and the conversation continues normally.
- A stopped reply is charged for what it used, and every estimated charge is recognisable as one.
- **Success signal:** no stopped reply vanishes after a reload; no `credit_usage_events` gap for
  stopped turns in reconciliation.

## Non-goals

- Showing estimated charges to users differently. The flag is for reconciliation first.
- Exact token counts for non-OpenAI vendors. A tokenizer stays an estimate for them.
- Continuing a stopped reply ("continue"). A later issue if wanted.

## User stories

Roles: user (any signed-in user with access to the chat), organization owner (pays the credits).

### US-1 A stopped reply stays in the chat (P1)

As a user, I want a reply I stopped to stay in the chat, so that I can still read and use what the
agent wrote.

- **US-1.1** Given a reply the user stopped after some text arrived, when they reload the chat,
  then the text they saw is still there.
- **US-1.2** Given a stopped reply, when the chat shows it, then it is marked "Stopped" with an icon
  and the word.
- **US-1.3** Given a reply stopped before any text arrived, when the user reloads the chat, then no
  empty reply is shown and their message stays.
- **US-1.4** Given a stopped reply with a tool call that had no result yet, when the user sends the
  next message, then the agent answers normally and the unfinished tool call is not shown.
- **US-1.5** Given a stopped reply with tool calls that finished, when the chat shows it, then those
  tool results are kept.

- **US-1.6** Given a reply the user stopped before any text arrived, when they send a new message,
  then the agent replies normally and answers with both of their messages in view.
- **US-1.7** Given a stopped reply with text, when the user sends a new message, then the agent
  replies normally.

### US-2 A stopped reply is charged for what it used (P1)

As an organization owner, I want stopped replies charged for what they used, so that credits match
what the providers bill and stopping isn't a way around billing.

- **US-2.1** Given a reply with several steps, when the user stops it during a later step, then the
  finished steps are charged with their measured usage.
- **US-2.2** Given a reply stopped during a step, when the turn ends, then that step is charged with
  an estimate of its input and the output the user saw.
- **US-2.3** Rule: an estimated charge is recorded as estimated, never as measured.
- **US-2.4** Given a reply stopped before the model call started, when the turn ends, then nothing is
  charged.
- **US-2.5** Given credits are disabled, when a reply is stopped, then nothing is charged and the
  reply is still kept.
- **US-2.6** Rule: a stopped turn is charged at most once, even if the stop is sent twice.

## Testing

| Criterion            | Level                | Folder                  |
| -------------------- | -------------------- | ----------------------- |
| US-1.1, US-1.3       | API (WebSocket)      | `apps/api/test/chat/`   |
| US-1.2               | unit + visual review | `apps/web/test/`        |
| US-1.4 to US-1.7     | API (WebSocket)      | `apps/api/test/chat/`   |
| US-2.1 to US-2.6     | API (WebSocket)      | `apps/api/test/credit/` |
| `estimateTokenCount` | unit                 | `apps/api/test/credit/` |

## Standards checklist

- **Deletion:** a stopped reply is a normal chat message; it follows the chat's deletion.
- **Retention:** n/a. No new data with its own expiry.
- **Erasure:** n/a. No new personal data; the message is covered by chat erasure.
- **Docs:** none exists yet for chat behaviour; credits docs page if one exists gets one line on
  stopped replies. Stated in the PR body.

## Decisions

**Charge measured steps plus a flagged estimate.** The SDK can't report the cut-off step. Leaving it
free makes stop a billing bypass; draining the provider stream for real usage would keep the model
generating, so stop would save nothing. LibreChat uses the same pattern. Alternatives that lost:
finished steps only, and charging nothing.

**Estimate with `gpt-tokenizer` in `@repo/ai-core`.** Exact for OpenAI, close for others, no extra
API call. `@repo/ai-core` is the server-only home of usage normalization, and the web never loads
it. One file imports the package. Alternatives that lost: provider count APIs (an extra call per
stop, vendor code), characters divided by 4, and anchoring on the last measured step.

## Design

- **Saving** (`chat.service.ts`, `onEnd` of `createUIMessageStream`): on `isAborted`, save
  `responseMessage` after dropping tool parts without a result. Skip saving when no text,
  reasoning or finished tool part is left (US-1.3). Mark it with message metadata
  `{ endedBy: 'stop' }`. The web shows the "Stopped" row for that metadata.
- **Measured part** (`streamText`'s `onAbort`): settle `normalizeUsage(provider, event.steps)` for
  the finished steps, idempotency key `chat:<callId>:measured`.
- **Estimated part**: `estimateTokenCount(text)` in `packages/ai-core/src/usage/estimate-token-count.ts`,
  the only importer of `gpt-tokenizer`, `o200k_base` encoding loaded lazily on first use. Input =
  the cut-off step's prompt (instructions, model messages, tool definitions) serialized; output =
  the text and reasoning the user saw in that step. All estimated input counts as uncached: no
  cache-read share is applied, so long cached chats are overcharged on this step only, and the
  `estimated` flag lets reconciliation find it. Settled with idempotency key
  `chat:<callId>:estimated`.
- **Ledger** (`packages/database`, migration via `db:generate`): `credit_usage_events.usage_source`,
  `'measured' | 'estimated'`, default `'measured'`.
- **Pre-start abort** (from #581): `streamChatRun` returns before any model call, so no `onAbort` and
  no charge (US-2.4).
