---
type: reference
---

# Stopped chat replies: saving and billing research (2026-12-11)

Reference note for issue #582 ([PRD](../582-stopped-reply/prd.md)). What happens to a stopped reply
today, what the AI SDK reports for it, and how other projects save and bill stopped streams.

## Current behaviour

- `runChatStream` persists the user message before streaming. The assistant message is saved in
  `createUIMessageStream`'s `onEnd`, which returns early when `isAborted` is true. A stopped reply
  is never saved and disappears on the next load.
- Credits: `streamText`'s `onEnd` settles usage. A stopped run ends in `onAbort` instead, so it is
  never charged.

## What AI SDK 7.1.0 reports on a stop

- `onAbort` receives `GenerateTextAbortEvent`: `callId`, `reason`, and `steps`, documented as
  "Details for all previously finished steps". The step cut off by the stop has no usage.
- Most providers send token usage only at the end of a step, so the cut-off step's usage is
  unknown to us.
- `createUIMessageStream`'s `onEnd` still receives `responseMessage` with `isAborted: true`: the
  partial message the client saw.

## How others handle it

- **LibreChat**: stopped agent turns used to be billed with a text estimate only. PR #15889 bills
  the usage the provider reported for a stopped turn, labelled `context: 'abort'`, and falls back to
  the text estimate when the provider reported nothing. PR #13734 stores a stopped reply's usage on
  the message so its cost survives a reload. LibreChat counts with tiktoken.
- **LiteLLM**: fixed endpoint by endpoint, some cases still open. A client disconnect bills
  estimated input tokens (#47178, #47436). Other routes keep reading the provider stream to its last
  chunk for the real usage (#49715, #54755). Open bugs: an explicit zero usage treated as missing and
  estimated (#37992); a disconnect before the first chunk logs nothing (#56851).
- **OpenRouter**: with providers that support stream cancellation, closing the connection stops
  generation and bills the tokens up to the stop. Other providers keep generating and bill the full
  reply. Gateways that need exact numbers look the cost up afterwards by generation id or drain the
  stream; one measured an estimate of 84 tokens against a real 1,707.

Takeaways: everyone bills stopped replies. Draining the stream is not an option for us: the
provider keeps generating, so stop would save nothing. Measured steps plus a flagged estimate for
the cut-off step is the LibreChat pattern.

## Tokenizer packages (dependency check)

Weekly downloads from npm on 2026-12-11.

| Package         | License | Last publish | Weekly downloads | Dependencies | Verdict                                                                        |
| --------------- | ------- | ------------ | ---------------- | ------------ | ------------------------------------------------------------------------------ |
| `gpt-tokenizer` | MIT     | 2026-11      | 3.5M             | none         | Chosen. Pure JS, ESM, bundled types, per-encoding subpath imports, maintained. |
| `js-tiktoken`   | MIT     | 2025-08      | 13.5M            | `base64-js`  | Runner-up. Most used, but no release for 16 months.                            |
| `tiktoken`      | MIT     | 2025-08      | 2.3M             | none         | No. WebAssembly adds loading work under Bun and tsdown.                        |

A tokenizer is exact for OpenAI models only. Anthropic, Google and Mistral tokenize differently,
so the count stays an estimate for them.

## Questions and answers

**If a user stops a reply, is it saved?** No. `onEnd` skips saving on abort; the text vanishes on
reload.

**How do other open-source projects bill a stopped stream?** See "How others handle it": measured
usage where the provider reported it, an estimate otherwise, labelled as such.

**How is the cut-off step estimated? tiktoken?** All its input counts as uncached (no cache-read share). A tokenizer (`gpt-tokenizer`, `o200k_base`) counts
the step's prompt and the text the user saw. It lives in `@repo/ai-core`, the server-only package
for usage, in one file that is the only importer of the package.

## Sources

- [LibreChat PR #15889: Bill stopped agent turns from provider usage](https://github.com/danny-avila/LibreChat/pull/15889)
- [LibreChat PR #13734: Persist context breakdown and usage cost](https://github.com/danny-avila/LibreChat/pull/13734)
- [LiteLLM #14457: usage lost on early stream termination](https://github.com/BerriAI/litellm/issues/14457)
- [LiteLLM PR #47178: price estimated input tokens on cancelled requests](https://github.com/BerriAI/litellm/pull/47178)
- [LiteLLM PR #49715: bill full provider usage on interrupted streams](https://github.com/BerriAI/litellm/pull/49715)
- [LiteLLM #37992: explicit zero usage charged as estimated](https://github.com/BerriAI/litellm/issues/37992)
- [OpenRouter: cancelling streams and billing](https://openrouter.zendesk.com/hc/en-us/articles/51691588409883-How-do-I-cancel-a-streaming-request-and-which-providers-stop-billing-when-I-do)
- [beyondoss/ai PR #173: drain a cancelled stream to the final usage](https://github.com/beyondoss/ai/pull/173)
