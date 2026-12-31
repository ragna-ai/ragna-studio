# Unconfigured providers: send nothing to a provider that isn't set up (PRD)

> **Status: implemented** (2026-12-28, PR #707). Issue #706. Extends #700. Builds on #620.

Spec format: [v2](../../README.md#spec-formats)

RAGNA Studio calls a model provider even when it has no API key. The provider rejects the request, but
the text has already left the server. This PRD stops the request, tells the operator what is off, and
makes a fully local setup easy to configure.

## Problem

- Chat titles and email sorting default to Anthropic, document search to OpenAI. Connecting a local
  model server (#700) changes none of them.
- An unset key is an empty string. The AI SDK accepts it and sends the request with the text in it: the
  first message of a chat, up to 2,000 characters of a mail, document chunks or a search query.
- The worker logs "Email sorting is off" at startup (#620), but still sends each mail it sorts.
- The installer accepts a local server as the only provider and doesn't mention these defaults.

Checked with the installed SDK packages and a stubbed `fetch`, not on a running instance.

## Goals

- A provider that isn't set up receives nothing.
- The operator sees which features are off and which settings turn them on.
- **Success signal:** an instance with only local models set up makes no request to a cloud AI provider.

## Non-goals

- Sign-in without Google or Microsoft: #209.
- Choosing allowed models per organization: #178.
- Local image and video models.
- Hiding models of an unconfigured provider in the model picker.

## User stories

Roles: operator, user.

### US-1 Nothing goes to a provider that isn't set up (P1)

As an operator, I want RAGNA Studio to call only the providers I set up, so that no text leaves my
server without my decision.

- **US-1.1** Given a provider without its required settings, when any text, image, video or embedding
  model of it is used, then no request is sent, and the error names the provider and the missing
  settings but no secret value.
- **US-1.2** Given the title provider isn't set up, when a user starts a chat, then the agent answers
  and the chat keeps the default title.
- **US-1.3** Given the email sorting provider isn't set up, when new mail arrives, then it stays without
  a category.
- **US-1.4** Given the embedding provider isn't set up, when a user adds a document to an agent, then
  the document is shown as failed.
- **US-1.5** Given a local server without a key, when its model is used, then the request is sent as
  before.

### US-2 See what is off (P1)

As an operator, I want a warning at startup for each feature without a provider, so that I notice it
before users do.

- **US-2.1** Given the provider for chat titles, email sorting or embeddings isn't set up, when RAGNA
  Studio starts, then one warning per feature names the feature, the missing settings and the settings
  that choose another provider.
- **US-2.2** Given an unknown provider for chat titles or email sorting, when RAGNA Studio starts, then
  the warning lists the valid values.
- **US-2.3** Given all three are set up, when RAGNA Studio starts, then there is no such warning.

### US-3 Set up a fully local instance (P2)

As an operator, I want to be asked for the local models each feature needs, so that they work without a
cloud provider.

- **US-3.1** Given a local server is the only provider entered in the installer, when the operator names
  a model for titles and email sorting, then both features use it.
- **US-3.2** Given the same, when the operator names an embedding model and its dimensions, then
  document search uses it on that server.
- **US-3.3** Given the same, when the operator skips a question, then the installer says which features
  stay off.
- **US-3.4** Rule: one docs section lists every setting of a fully local setup and what still needs an
  outside service.

## Testing

| Criterion     | Level                                   | Folder                                       |
| ------------- | --------------------------------------- | -------------------------------------------- |
| US-1.1, 1.5   | API, real provider adapter, HTTP faked  | `apps/api/test/agent/`                       |
| US-1.2        | API                                     | `apps/api/test/chat/`                        |
| US-1.3        | worker                                  | `apps/worker/test/email/`                    |
| US-1.4        | worker                                  | `apps/worker/test/knowledge/`                |
| US-2.1 to 2.3 | API and worker                          | `apps/api/test/config/`, `apps/worker/test/` |
| US-3.1 to 3.3 | script run of the installer's questions | n/a, no installer test setup exists          |
| US-3.4        | docs review                             | n/a                                          |

The usual test setup replaces the provider adapter, which would hide a sent request. US-1.1 therefore
runs in its own process, like the tests of #700.

## Standards checklist

- **Deletion:** n/a.
- **Retention:** n/a.
- **Erasure:** n/a.
- **Docs:** `self-hosting/optional-providers`, `self-hosting/configuration`, `self-hosting/architecture`
  (Outbound), `self-hosting/upgrades-and-backups`, `reference/environment-variables`.

## Decisions

**A provider needs its key even behind a custom base URL.** An operator can point
`ANTHROPIC_API_BASE_URL` at their own gateway, and some gateways need no key. They now have to set one,
and any placeholder works. The alternative was to skip the check for custom URLs. That adds an exception
to a rule that should be easy to trust. The upgrade notes say so.

## Design

**`@repo/ai-core`:** the four model getters (`getLanguageModel`, `getImageModel`, `getVideoModel`,
`getEmbeddingModel`) check the provider before they return a model. This is the only place that can hand
out a model, so no caller can forget the check. The required settings, known for language providers
today, cover every provider id.

| Provider            | Required                                                             |
| ------------------- | -------------------------------------------------------------------- |
| `bfl`               | `BFL_API_KEY`                                                        |
| `openai-compatible` | `EMBEDDING_API_BASE_URL`                                             |
| the others          | unchanged, see `packages/ai-core/src/providers/provider-env-vars.ts` |

**Callers** need no change. Titles, email sorting and document indexing already handle a failed call.

**Startup:** the check for email sorting becomes a shared one in `@repo/ai-core`. The API runs it for
titles, the worker for email sorting and embeddings.

**Installer:** the questions follow the local server URL in `ask_ai_keys`. Embeddings use the
`openai-compatible` profile with the same URL and key.
