---
type: reference
---

# AI building blocks: design review and research (2026-12-05)

Reference note for #532. It records why `@repo/ai-core` exists, how far it isolates the AI SDK, and
what the design review of the first PRD draft changed. The PRD is
[532-ai-core/prd.md](../532-ai-core/prd.md).

## How we got here

- PR #521 gave `@repo/knowledge` its own embedding model factory. It couldn't use `@repo/ai`'s
  because `@repo/ai` depends on `@repo/knowledge` (knowledge tools), so the reverse would be a cycle.
- Moving the agent tools out of `@repo/ai` was considered and rejected. The tools need
  `agent.service` and the image, video and LinkedIn services, about 3,400 lines and every app
  import.
- Splitting off the bottom layer (model factories, usage) moves about 300 lines with two workspace
  dependencies. Domain packages then sit between `@repo/ai-core` and `@repo/ai`.

## How deep the AI SDK goes

| Layer                  | Where                                                                       | Isolated by `@repo/ai-core` |
| ---------------------- | --------------------------------------------------------------------------- | --------------------------- |
| Vendor providers       | factory in `@repo/ai`, embedder in `@repo/knowledge`                        | yes                         |
| Vendor request options | image and video services in `@repo/ai`                                      | yes                         |
| `ai` runtime           | `generateText`, `streamText`, `tool`, `ToolSet` in `@repo/ai` and the apps  | no                          |
| Chat protocol and data | `UIMessage` in `apps/web`, `chat_message.parts` stored as `UIMessage` parts | no                          |
| Test mocks             | `ai/test` in `@repo/testing`                                                | no                          |

Wrapping the `ai` runtime would rebuild the SDK's own vendor-neutral layer and delay every new SDK
feature. It wouldn't make leaving the SDK cheaper either: stored messages and the web client's
stream protocol are the SDK's format, so a switch means a data migration with or without a wrapper.
So the `ai` runtime is a platform dependency, like Vue for the web app, and only vendor code moves.

`@ai-sdk/mcp` is the AI SDK's MCP client. Nothing imports it. RAGNA's MCP server uses
`@modelcontextprotocol/server` in `apps/api`, which this change doesn't touch.

## Review findings that changed the PRD

1. **Vendor code had almost no tests.** Only the BFL image options were asserted
   (`apps/worker/test/generation/gen-images-processor.test.ts`). Moving untested request mapping is
   how a wrong option ships silently. Practice: write characterization tests first, against the
   current code, and keep them green through the move. Feathers coined the term in _Working
   Effectively with Legacy Code_ (2004): the tests describe what the code does, not what it should
   do.
2. **AI SDK 7 ships a provider registry.** `createProviderRegistry` serves language, image, video
   and embedding models by `provider:model` id and throws `NoSuchProviderError` or
   `NoSuchModelError` for unknown ids. Checked in the installed `ai@7.0.185` types. The SDK docs
   recommend one registry file that the rest of the code imports. A hand-built `Record` registry on
   top would be a second registry.
3. **Provider ids had several sources.** `imageGenProviders`, `videoGenProviders`,
   `VERIFIED_PROVIDERS` (usage, money code) and a `'google-vertex'` check in
   `apps/api/src/validation/gen-video.schema.ts`. `@repo/ai-core` owns the ids; the rest derive
   from them.
4. **"Knows no vendor" overclaimed.** Vendor behaviour (BFL draft and enhance, Vertex-only video
   settings) still branches on provider ids. The honest goal is "imports no `@ai-sdk/*`". Driving
   that behaviour from model capabilities is a separate follow-up.
5. **Dependency rules need tooling.** `turbo boundaries` tags enforce which workspace packages may
   depend on which, transitively, but can't ban npm packages by name (RFC discussion #9435). The
   "only `@repo/ai-core` imports `@ai-sdk/*`" rule therefore needs an oxlint
   `no-restricted-imports` rule.
6. **Eager providers change test import order.** A registry built at import time captures whatever
   `@ai-sdk/*` module is loaded then. Bun's `mock.module` calls must run before `@repo/ai-core` is
   first imported. The test preloads do that; a test that mocks a provider itself would not.
7. **Small edges.** `@repo/ai-core` reads secrets, so it joins `SERVER_ONLY_PACKAGES` in
   `scripts/check-web-type-graph.mjs`. The openai-compatible provider names (`embedding`,
   `lmstudio`) reach provider metadata and must stay identical. `AI_SDK_LOG_WARNINGS` is set as an
   import side effect, so the package must not declare `"sideEffects": false`.

## Other projects

- **Vercel ai-chatbot** keeps model setup in one file (`lib/ai/providers.ts`) and uses
  `customProvider` only to swap in mock models for tests.
- **LobeHub** splits `@lobechat/model-runtime` (provider abstraction, one folder per provider) from
  `@lobechat/agent-runtime`, the same layering as `@repo/ai-core` and `@repo/ai`. It also runs its
  own chat protocol over 80+ providers, the full abstraction we chose not to build.

## Sources

- [AI SDK: provider and model management](https://ai-sdk.dev/docs/ai-sdk-core/provider-management)
- [Turborepo: boundaries reference](https://turborepo.dev/docs/reference/boundaries)
- [Turborepo: Boundaries RFC, discussion #9435](https://github.com/vercel/turborepo/discussions/9435)
- [Characterization test](https://en.wikipedia.org/wiki/Characterization_test)
- [Characterization, regression and approval tests](https://understandlegacycode.com/blog/characterization-tests-or-approval-tests/)
- [LobeHub architecture (DeepWiki)](https://deepwiki.com/lobehub/lobe-chat)
- [vercel/ai-chatbot `lib/ai/providers.ts`](https://github.com/vercel/ai-chatbot/blob/main/lib/ai/providers.ts)
