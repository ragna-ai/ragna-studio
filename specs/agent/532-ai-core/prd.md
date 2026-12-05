# AI building blocks: split `@repo/ai-core` out of `@repo/ai` (PRD)

> **Status: proposed** (2026-12-05). Issue #532, part of epic #516.

Domain packages can't build AI models today without a dependency cycle. This PRD moves the AI building
blocks (model factories and usage normalization) into a new package, `@repo/ai-core`. `@repo/ai` keeps
the agent runtime. Nothing changes for users.

## Problem

`@repo/ai` holds two layers. The bottom layer builds models from providers and normalizes token usage.
The top layer is the agent runtime: tools for every domain, `agent.service`, and the image, video and
LinkedIn generation services. The top layer depends on domain packages, including `@repo/knowledge`.
So `@repo/knowledge` can't use the bottom layer: it builds its own embedding models
(`createEmbeddingModel` in `engine/ragna/embedding-profiles.ts`) and declares its own `@ai-sdk/*`
dependencies. Every later domain package that needs an LLM would hit the same cycle.

The factories also take `provider: string` and an unused `credentials?: any`, and pick the provider in a
`switch` with a runtime `default: throw`.

## Goals

- Domain packages build models through one package that depends on no domain code.
- Provider construction (base URLs, API keys, SDK factories) lives in one place.
- **Success signal:** `@repo/knowledge` has no `@ai-sdk/*` dependency and no model factory of its own.

## Non-goals

- Moving the agent tools out of `@repo/ai`. Rejected: tools need `agent.service` and the generation
  services, so that move touches about 3,400 lines and every app import.
- Deleting the legacy `embedding.service.ts` and `EMBEDDING_MODEL_ID`. They go with the old chunk
  table in #531.
- Moving the `ai` re-exports (`generateText`, `streamText`, `z`, ...) out of `@repo/ai`.
- Typing the `provider` column of `ai_models` or generation records in the database.

## User stories

Roles: RAGNA developer (works on the monorepo). No product role changes.

### US-1 Build models without the agent runtime (P1)

As a RAGNA developer working on a domain package, I want to build language, image, video and
embedding models without depending on `@repo/ai`, so that my package can also ship agent tools
without a dependency cycle.

- **US-1.1** Rule: `@repo/ai-core` depends on no domain package and no agent code. Its workspace
  dependencies are `@repo/config` and `@repo/logger` only.
- **US-1.2** Given a knowledge base on any configured embedding profile (OpenAI, Mistral,
  OpenAI-compatible), when a file is ingested, then its embeddings come from that profile's provider
  and model, as today.
- **US-1.3** Given a model row whose provider is unknown, when a chat or agent run builds its model,
  then it fails with "Unsupported provider", as today.

### US-2 One place for provider setup (P1)

As a RAGNA developer, I want every AI SDK provider created in one package, so that adding a provider
or changing its credentials touches one file.

- **US-2.1** Rule: only `@repo/ai-core` calls the provider factories of `@ai-sdk/*` packages. Type
  imports and SDK helpers elsewhere are fine.
- **US-2.2** Given the existing chats, agent runs, workflows, mail drafting and image and video
  generation, when they run after the move, then their behaviour and recorded usage are unchanged.

## Testing

| Criterion | Level        | Folder                                             |
| --------- | ------------ | -------------------------------------------------- |
| US-1.1    | review       | `packages/ai-core/package.json`                    |
| US-1.2    | worker       | `apps/worker/test/knowledge/`                      |
| US-1.3    | worker       | `apps/worker/test/smoke/`                          |
| US-2.1    | review       | grep for `create*` from `@ai-sdk/*`                |
| US-2.2    | API + worker | full `pnpm test:api` and `pnpm test:worker` suites |

## Standards checklist

- **Deletion:** n/a, no data.
- **Retention:** n/a.
- **Erasure:** n/a.
- **Docs:** none. No user-visible change and no new env vars.

## Decisions

**Split off the bottom layer, not the agent runtime.** The new package holds about 300 lines and two
workspace dependencies. Domain packages sit between it and `@repo/ai`. The alternative, a new package
for agent tools, also needs `agent.service` and the generation services, and moves about 3,400 lines.

## Design

**`@repo/ai-core`** (server only, `.` export only), shaped like its siblings:

- `src/models/`: `getLanguageModel`, `getImageModel`, `getVideoModel`, `getEmbeddingModel`. Each kind
  has a zod enum of provider ids and a `Record<ProviderId, (model: string) => Model>` registry, so a new
  id without an implementation fails type-checking. Each factory takes `{ provider: string; model:
  string }`, parses `provider` against its enum and throws `Unsupported provider: <id>` when parsing
  fails. Callers pass strings from database rows, so the parse is the boundary. `credentials` and the
  default values go.
- Provider ids: language `anthropic`, `google-genai`, `google-vertex`, `openai`, `mistral`,
  `lm-studio`. Image `bfl`, `google-vertex`, `openai`. Video `google-vertex`, `bfl`. Embedding
  `openai`, `mistral`, `openai-compatible` (embedding base URL and key from config, as knowledge does
  today). The legacy `lm-studio` embedding case has no caller and goes.
- `src/usage/`: `normalizeUsage` and `NormalizedUsage`, moved unchanged.
- The entry point sets `AI_SDK_LOG_WARNINGS` from config, moved from `@repo/ai`'s index.
- Dependencies: the `@ai-sdk/*` provider packages, `ai` and `zod` (catalog), `@repo/config`,
  `@repo/logger`.

**`@repo/ai`**: `factories/` and `usage.ts` are deleted. Services import from `@repo/ai-core`. It keeps
`@ai-sdk/mcp`, `@ai-sdk/provider` and the provider packages it needs for option types.

**`@repo/knowledge`**: `createEmbeddingModel` is deleted. `createProfileEmbedder` calls
`getEmbeddingModel({ provider: profile.id, model: profile.model })`. Its `@ai-sdk/*` dependencies go.

**Apps**: `apps/api` and `apps/worker` import `getLanguageModel` and `normalizeUsage` from
`@repo/ai-core` and declare the dependency. `@repo/ai` doesn't re-export them.

**Tests**: `@repo/testing` mocks AI SDK providers by module specifier. It gains `@ai-sdk/mistral` and
`@ai-sdk/openai-compatible`, so the embedding profiles can be tested without network calls.

**Repo map**: AGENTS.md gets a row for `@repo/ai-core`; `pnpm check:agents-md` must pass.
