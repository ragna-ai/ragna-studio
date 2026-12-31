# AI building blocks: split `@repo/ai-core` out of `@repo/ai` (PRD)

> **Status: implemented** (2026-12-05, PR #534). Issue #532, part of epic #516. Research and review:
> [ai-core-review-2026-12-05.md](../reference/ai-core-review-2026-12-05.md).

Spec format: [v2](../../README.md#spec-formats)

Domain packages can't build AI models today without a dependency cycle. This PRD moves the AI building
blocks (provider setup, vendor request options and usage normalization) into a new package,
`@repo/ai-core`. `@repo/ai` keeps the agent runtime and imports no vendor SDK. Nothing changes for
users.

## Problem

`@repo/ai` holds two layers. The bottom layer builds models from providers and normalizes token usage.
The top layer is the agent runtime: tools for every domain, `agent.service`, and the image, video and
LinkedIn generation services. The top layer depends on domain packages, including `@repo/knowledge`.
So `@repo/knowledge` can't use the bottom layer: it builds its own embedding models and declares its
own `@ai-sdk/*` dependencies. Every later domain package that needs an LLM would hit the same cycle.

Vendor code is spread out too. The image and video services build BFL, Vertex and OpenAI request
options and parse BFL's response metadata. Provider ids live in four lists. Apart from the BFL image
options, none of this vendor code is covered by tests.

## Goals

- Domain packages build models through one package that depends on no domain code.
- Vendor SDK code (provider setup, request options, response metadata) lives in one package.
- **Success signal:** `@repo/ai` and `@repo/knowledge` declare no `@ai-sdk/*` package, and lint fails
  when one is imported elsewhere.

## Non-goals

- Moving the agent tools out of `@repo/ai`. Rejected: tools need `agent.service` and the generation
  services, about 3,400 lines and every app import.
- Driving vendor behaviour (BFL draft and enhance, Vertex-only video settings) from model capabilities
  instead of provider ids. Follow-up issue.
- Deleting the legacy `embedding.service.ts` and `EMBEDDING_MODEL_ID`. They go with #531.
- An own abstraction over the `ai` runtime (generate, stream, tools, messages). See Decisions.
- Typing the `provider` column of `ai_models` or generation records in the database.

## User stories

Roles: RAGNA developer (works on the monorepo). No product role changes.

### US-1 Build models without the agent runtime (P1)

As a RAGNA developer working on a domain package, I want to build language, image, video and
embedding models without depending on `@repo/ai`, so that my package can also ship agent tools
without a dependency cycle.

- **US-1.1** Rule: `@repo/ai-core` imports no workspace package except `@repo/config` and
  `@repo/logger`. Lint enforces it.
- **US-1.2** Given a knowledge base on any embedding profile (OpenAI, Mistral, OpenAI-compatible),
  when a file is ingested, then its embeddings come from that profile's provider and model, as today.
- **US-1.3** Given a model row whose provider is unknown, when a chat or agent run builds its model,
  then it fails with "Unsupported provider", as today.

### US-2 One place for vendor code (P1)

As a RAGNA developer, I want all vendor SDK code in one package, so that adding, changing or swapping
a vendor never touches the agent runtime or a domain package.

- **US-2.1** Rule: only `@repo/ai-core` imports `@ai-sdk/*` packages. `apps/web` (`@ai-sdk/vue`) and
  `@repo/testing` (mocks) are exempt. Lint enforces it.
- **US-2.2** Given an image request for each vendor (BFL, Vertex, OpenAI) and each resolution, when it
  runs, then the vendor receives the same call options as before the move.
- **US-2.3** Given a video request on each path (BFL standard, BFL draft, BFL enhance, Veo), when it
  runs, then the vendor receives the same call options and a draft keeps its draft cache, as before.
- **US-2.4** Given an image request with a seed or negative prompt on Vertex, when it runs, then the
  setting is dropped with a warning, as today.
- **US-2.5** Rule: provider ids are defined once, in `@repo/ai-core`. A new language provider doesn't
  type-check until its usage reporting is marked verified or unverified.
- **US-2.6** Given the existing chats, agent runs, workflows and mail drafting, when they run after the
  move, then their behaviour and recorded usage are unchanged.

## Testing

US-2.2 to US-2.4 are characterization tests. They land first and pass on the code before the move,
then stay green through it.

| Criterion | Level        | Folder                                             |
| --------- | ------------ | -------------------------------------------------- |
| US-1.1    | lint         | `.oxlintrc.json` (`pnpm lint`)                     |
| US-1.2    | worker       | `apps/worker/test/knowledge/`                      |
| US-1.3    | worker       | `apps/worker/test/smoke/`                          |
| US-2.1    | lint         | `.oxlintrc.json` (`pnpm lint`)                     |
| US-2.2    | worker       | `apps/worker/test/generation/`                     |
| US-2.3    | worker       | `apps/worker/test/generation/`                     |
| US-2.4    | worker       | `apps/worker/test/generation/`                     |
| US-2.5    | type-check   | `pnpm check-types`                                 |
| US-2.6    | API + worker | full `pnpm test:api` and `pnpm test:worker` suites |

## Standards checklist

- **Deletion:** n/a, no data.
- **Retention:** n/a.
- **Erasure:** n/a.
- **Docs:** none. No user-visible change and no new env vars.

## Decisions

**Split off the bottom layer, not the agent runtime.** The new package holds the vendor code and two
workspace dependencies. Domain packages sit between it and `@repo/ai`. The alternative, a package for
agent tools, also needs `agent.service` and the generation services, and moves about 3,400 lines.

**The `ai` runtime is a platform dependency; vendors are isolated.** `@repo/ai`, domain packages and
apps keep using `ai` directly. Wrapping the runtime would rebuild the AI SDK's own vendor-neutral layer
and delay every new SDK feature. It wouldn't make a later swap cheaper: chat messages are stored as
`UIMessage` parts and the web client speaks the SDK's stream protocol.

**The AI SDK's provider registry, not our own.** `createProviderRegistry` already serves all four
model kinds by id. A hand-built `Record` registry on top would be a second registry to keep in sync.

## Design

**`@repo/ai-core`** (server only, `.` export only), shaped like its siblings:

- `src/providers/`: one `createProviderRegistry` with one entry per vendor: `anthropic`,
  `google-genai`, `google-vertex`, `openai`, `mistral`, `lm-studio`, `bfl`, `openai-compatible`
  (embedding endpoint from config, as knowledge does today). Built on first use, not at import, so a
  test's `mock.module` still applies. Provider settings and names (`lmstudio`, `embedding`) stay
  exactly as today.
- Provider ids per model kind are zod enums over the registry keys: language (`anthropic`,
  `google-genai`, `google-vertex`, `openai`, `mistral`, `lm-studio`), image (`bfl`, `google-vertex`,
  `openai`), video (`google-vertex`, `bfl`), embedding (`openai`, `mistral`, `openai-compatible`).
- `getLanguageModel`, `getImageModel`, `getVideoModel`, `getEmbeddingModel` take
  `{ provider: string; model: string }`. They parse `provider` with the kind's enum, throw
  `Unsupported provider: <id>` when it fails, then ask the registry. `credentials` and defaults go.
- `src/vendors/`: one module per vendor (`bfl`, `vertex`, `openai`). Each translates our settings
  (resolution, aspect ratio, seed, negative prompt, draft) into call options and holds the vendor value
  maps and the warnings for dropped settings. `bfl` also reads the draft cache URL from response
  metadata. Image call options come from a `Record<ImageProviderId, ...>`; the video service keeps
  its branching and calls the vendor helpers.
- `src/usage/`: `normalizeUsage` and `NormalizedUsage`. The verified set becomes a
  `Record<LanguageProviderId, boolean>`.
- The entry point sets `AI_SDK_LOG_WARNINGS` from config. No `"sideEffects": false`.
- Dependencies: the `@ai-sdk/*` provider packages, `@ai-sdk/provider`, `ai`, `zod` (catalog),
  `@repo/config`, `@repo/logger`.

**`@repo/ai`**: `factories/` and `usage.ts` go. `imageGenProviders` and `videoGenProviders` derive from
the `@repo/ai-core` enums. The vendor type re-exports in `types/index.ts` go. All `@ai-sdk/*`
dependencies go, including `@ai-sdk/mcp`, the AI SDK's MCP client, which nothing imports (RAGNA's MCP
server uses `@modelcontextprotocol/server` in `apps/api`).

**`@repo/knowledge`**: `createEmbeddingModel` and its `@ai-sdk/*` dependencies go.
`createProfileEmbedder` calls `getEmbeddingModel({ provider: profile.id, model: profile.model })`.

**Apps**: `apps/api` and `apps/worker` import `getLanguageModel` and `normalizeUsage` from
`@repo/ai-core`. The `'google-vertex'` check in `apps/api/src/validation/gen-video.schema.ts` uses the
shared id. `@repo/ai` doesn't re-export `@repo/ai-core`.

**Guards**: oxlint `no-restricted-imports` bans `@ai-sdk/*` outside the exempt paths, and other
`@repo/*` packages inside `packages/ai-core`. `@repo/ai-core` joins `SERVER_ONLY_PACKAGES` in
`scripts/check-web-type-graph.mjs`. AGENTS.md gets a row for it.

**Tests**: `@repo/testing` mocks every vendor in the registry, adding `@ai-sdk/google`,
`@ai-sdk/mistral` and `@ai-sdk/openai-compatible`.
