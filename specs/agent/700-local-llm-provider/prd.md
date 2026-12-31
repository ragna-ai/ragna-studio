# Local LLM: chat with models on your own server (PRD)

> **Status: implemented** (2026-12-28, PR #702). Issue #700. Builds on #620.

Spec format: [v2](../../README.md#spec-formats)

An operator can't tell today how to use their own model server in chat. This PRD adds one
provider, `local-llm`, for any server that speaks the OpenAI API, and documents how to add a model to
the catalog. It replaces the `lm-studio` provider.

## Problem

- `lm-studio` already works with any OpenAI-compatible server, such as Ollama or vLLM. The name and
  the `LMSTUDIO_*` settings hide that.
- The README and docs list LM Studio for chat, but the catalog has no such model. The seed only fills
  an empty `ai_models` table and the API only lists models. The operator has to insert a row by hand,
  and no docs page explains how.

## Goals

- An operator connects a model server with two settings, and the docs say which values a model needs in
  the catalog.
- Settings and ids name no vendor. The docs say which servers work.
- **Success signal:** an instance with only a local server configured answers in chat, following only the docs.

## Non-goals

- Several local servers at once. A gateway such as LiteLLM can combine them.
- An admin page, command or setting for adding models.
- Removing or hiding a model: #178. Deleting a row also deletes the agents that use it.
- Image and video models on a local server.
- Backward compatibility or an upgrade path for `lm-studio` and `LMSTUDIO_*`. The docs describe only
  `local-llm`.

## User stories

Roles: operator, user.

### US-1 Connect a local model server (P1)

As an operator, I want to connect my own model server, so that chats stay on infrastructure I control.

- **US-1.1** Given `LOCAL_LLM_API_BASE_URL` is set and a `local-llm` model is in the catalog, when a
  user chats with an agent on that model, then the request goes to that server with the model's name.
- **US-1.2** Given no `LOCAL_LLM_API_KEY`, when a request is sent, then it carries no authorization
  header.
- **US-1.3** Given a streamed answer, when it ends, then the token counts the server reports are
  recorded.
- **US-1.4** Given embeddings use the `openai-compatible` profile, when both are configured, then chat
  and embeddings each use their own server.
- **US-1.5** Given email sorting uses a `local-llm` model, when a message is sorted, then the request
  carries the JSON schema with the category names.

### US-2 Add a model to the catalog (P1)

As an operator, I want to know which row a model needs, so that users can pick it.

- **US-2.1** Given a row in `ai_models` with the documented values, when a user opens the model picker,
  then they can pick the model for an agent.
- **US-2.2** Rule: the docs list every field a model needs and every valid `provider` value with the
  settings it uses. They contain no SQL.
- **US-2.3** Given a row with an unknown provider, when a user chats with an agent on that model, then
  the run fails, and the log names the unsupported provider.

### US-3 Recognize a local model (P2)

As a user, I want to see that a model is local, so that I know where my chat is processed.

- **US-3.1** Given a `local-llm` model, when a user opens the model picker, then it is shown as
  "Local", followed by its display name.

## Testing

| Criterion     | Level         | Folder                   |
| ------------- | ------------- | ------------------------ |
| US-1.1 to 1.5 | API           | `apps/api/test/agent/`   |
| US-2.1        | API           | `apps/api/test/aimodel/` |
| US-2.2        | docs review   | n/a                      |
| US-2.3        | API           | `apps/api/test/agent/`   |
| US-3.1        | web unit test | `apps/web/test/`         |

US-1 runs the real provider adapter with the HTTP call faked, because a mocked adapter would not show
what is sent.

## Standards checklist

- **Deletion:** n/a, nothing is deleted. Retiring a model is #178.
- **Retention:** n/a.
- **Erasure:** n/a, no personal data.
- **Docs:** `reference/environment-variables`, `self-hosting/optional-providers`,
  `self-hosting/architecture`, `getting-started/introduction`, plus the README. New section: "Use a
  local model", with the provider ids, the model fields and examples for Ollama, LM Studio and vLLM.

## Decisions

**The database is the only list of models.** A list in `.env` would be a second source: removing a name
there could not remove the model, because agents depend on its row.

**Chat gets its own provider id.** `openai-compatible` stays the id for embeddings. Chat and embeddings
often run on different servers, and one id would need two sets of settings.

## Design

**Settings:** `LOCAL_LLM_API_BASE_URL` and `LOCAL_LLM_API_KEY` (optional). They replace
`LMSTUDIO_API_BASE_URL` and `LMSTUDIO_API_KEY`.

**`@repo/ai-core`:** `local-llm` replaces `lm-studio` in the provider ids, the registry, the required
settings and the verified usage providers. The registry entry asks for usage in streams
(`includeUsage`) and always sends the JSON schema for structured output. Only email sorting uses
structured output, and its model is chosen with `EMAIL_CLASSIFY_MODEL`, so no switch is needed.

**Adding a model** (docs only, no code, no SQL). The docs describe the `ai_models` fields:

| Field                         | Value for a local model                      |
| ----------------------------- | -------------------------------------------- |
| `id`                          | A new UUIDv7                                 |
| `provider`                    | `local-llm`                                  |
| `model`                       | The name the server uses, such as `qwen3:8b` |
| `modality`, `family`          | `text`, `llm`                                |
| `size`                        | `small`, `medium`, `large` or `xlarge`       |
| `display_name`, `description` | What users see                               |
| `updated_at`                  | The current time                             |

The other fields have defaults or stay empty.

Pricing stays empty, so with `CREDITS_ENABLED` on, runs on the model are refused, as for any model without
pricing. The docs say so.

**Installer:** `scripts/install.sh` asks for an OAI-Compatible server and accepts it instead of a cloud key.

**Web:** the picker already turns `local-llm` into "Local". The test keeps it that way.

**Glossary:** add "model provider", the service behind an AI model. "Provider" alone means the vendor
of an integration.
