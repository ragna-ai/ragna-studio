---
type: reference
---

# Glossary

One term per concept. Code, specs, docs and UI text use the term in the first column. Words under
_Avoid_ mean something else here, or several things, so never use them alone for this concept.

Add a term in the same PR that introduces it. Change a term only together with the code that uses it.

## Roles

Role names are always qualified. The full table, with storage and code identifiers, is in the
[organizations v3 PRD glossary](./organizations/v3-prd.md#glossary).

| Term              | Meaning                                                                             | _Avoid_                     |
| ----------------- | ----------------------------------------------------------------------------------- | --------------------------- |
| platform admin    | Operator of a RAGNA Studio instance.                                                | admin                       |
| operator          | Installs and runs a RAGNA Studio instance on its own server. Works outside the app. | platform admin, admin       |
| org owner, admin  | Organization roles. One owner per organization.                                     | admin, owner (unqualified)  |
| org member        | Anyone with an organization membership, whatever the role.                          | member                      |
| workspace manager | Workspace role that runs the workspace.                                             | admin, owner                |
| workspace editor  | Workspace role that works with the content.                                         | member, user (for the role) |
| user              | Any signed-in person, whatever their roles.                                         | member, account             |

## Integrations

| Term                | Meaning                                                                                                                            | _Avoid_                                                    |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| provider            | The vendor behind an integration: `google`, `microsoft`, `linkedin`.                                                               | vendor (in code), integration                              |
| integration         | One capability at a provider that RAGNA Studio can use: `gmail`, `outlook-mail`, `google-drive`. Defined in `INTEGRATION_CATALOG`. | connector (in code), provider                              |
| integration catalog | The list of integrations, `INTEGRATION_CATALOG` in `@repo/integrations/catalog`.                                                   | catalog (unqualified)                                      |
| connection          | A user's or workspace's linked external account at a provider, with its tokens. Table `integration_connections`.                   | account (that is better-auth's login account), integration |
| account             | A better-auth login method of a user (Google, Microsoft, Apple sign-in). Table `account`.                                          | connection                                                 |
| passkey             | A WebAuthn credential on a user's device that signs them in. A user can have several. Table `passkeys`.                            | security key, account                                      |
| social post         | A post a user or agent writes in RAGNA Studio and publishes to a social network. Draft, published or failed. Table `social_posts`. | post (unqualified), share                                  |

## Agents and AI

| Term             | Meaning                                                                                                                                  | _Avoid_                                                 |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| agent            | A configured assistant in a workspace: model, system prompt, context and tools.                                                          | assistant, bot                                          |
| agent tool       | A capability an agent's editor switches on. One agent tool can give the model several AI SDK tools (`datasets` gives seven).             | tool (where AI SDK tools are near)                      |
| agent tool grant | One agent tool switched on for an agent, with its access level (`read` or `write`) when the tool has levels. Stored in `tool_grants`.    | integration tool, enabled tool                          |
| agent mark       | An agent's small square sign: its icon on its tone, or its uploaded image. Without either, the robotic icon on a tone from the agent id. | avatar, logo                                            |
| agent version    | An immutable snapshot of an agent's configuration, written when it is locked or approved. Numbered 1, 2, 3 per agent (`agent_versions`). | revision, snapshot                                      |
| agent lock       | An agent users can't change: it points at its current agent version. Only the agent itself still writes its memory.                      | freeze, read-only                                       |
| unattended run   | A run of an agent with nobody watching: task runs, later workflows. Needs an agent version approved for unattended runs.                 | background run, autonomous run                          |
| chat run         | One reply an agent generates in a chat, from the user's message to `done`, error or stop. At most one per chat at a time (`chatRunId`).  | turn, reply, generation, stream                         |
| AI SDK tool      | One function the model can call, an entry in the AI SDK `ToolSet`.                                                                       | agent tool                                              |
| tool definition  | One AI SDK tool written once for every consumer: name, description, input schema, access and `execute` (`ToolDefinition`).               | tool spec, tool config                                  |
| tool failure     | An expected tool outcome returned to the model as `{ status, message }` (`ToolFailure`), such as not connected or too large.             | tool error (for returned outcomes)                      |
| AI model         | A row in `ai_models`: model provider, model id and capabilities.                                                                         | model (where data models are near)                      |
| model provider   | The service behind an AI model, such as `anthropic`, `openai` or `local-llm`. Column `ai_models.provider`.                               | provider (that is the vendor of an integration), vendor |
| template         | A predefined agent a user can create an agent from (`agent_templates`).                                                                  | preset                                                  |
| knowledge base   | The files an agent answers from. Each agent has exactly one, created with it. Table `knowledge_bases`.                                   | corpus, collection, library, context documents          |
| knowledge file   | One file in a knowledge base, with its indexing status. Table `knowledge_files`.                                                         | document (that is a workspace document), upload         |
| knowledge engine | What indexes and searches knowledge files: `ragna` (built in) or a hosted service. Contract `KnowledgeEngine`.                           | provider (that is a vendor), backend, vector store      |
| chunk            | One stored retrieval unit of a knowledge file: text, heading path and one embedding. Built from one or more segments.                    | node, split                                             |
| passage          | What a knowledge search returns: one chunk, or neighbouring chunks merged, with file and heading path.                                   | chunk (for search results), snippet, hit                |
| segment          | One piece of text from a split (paragraph, sentence). Merged into chunks, never stored on its own.                                       | chunk, split (for the piece)                            |

## Tasks and tones

| Term            | Meaning                                                                                                                    | _Avoid_                                                |
| --------------- | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| tone            | One of the eight identity colours (sea, sage, ochre, clay, dusk, plum, rose, stone) shared by agent marks and task labels. | colour (for the stored value), palette                 |
| task label      | A workspace-wide category on tasks, shown as a tag with its tone's dot.                                                    | tag (for the domain object; `Tag` is only the UI chip) |
| task comment    | A markdown note on a task, written by a user or an agent. Agent comments can't be edited.                                  | note, reply, message                                   |
| task attachment | A file a user attached to a task. Agents read its extracted text.                                                          | file (for the link), document, upload                  |
| task run        | One time the assigned agent works a task in the background, started by a user. Table `task_runs`.                          | job (that is the BullMQ job), execution, workflow run  |
| proposed task   | A subtask an agent created during a task run. Locked until a user accepts it: nobody can move, assign or start it.         | draft task, suggestion, pending task                   |

## Users and emails

| Term                | Meaning                                                                                                     | _Avoid_                                          |
| ------------------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| language            | The language a user sees the app and gets emails in: `en` or `de`. `locale` in code, column `users.locale`. | lang, translation (for the setting)              |
| transactional email | An email RAGNA Studio sends on an event in the user's account: welcome, invitation, passkey added.          | notification (that is the in-app one)            |
| mailbox draft       | The draft in Gmail or Outlook that an email draft in RAGNA Studio is written to.                            | provider draft, Gmail draft (for both vendors)   |
| remote image        | An image in a received email that the browser loads from a host the sender chose.                           | external image, tracking pixel (for all of them) |

## Workflows

| Term          | Meaning                                                                                                                      | _Avoid_                           |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| trigger       | What starts a workflow: by hand or on a schedule. One per workflow; not a numbered step.                                     | start node, step 0                |
| workflow step | One unit of work in a workflow after the trigger: agent, agent team, condition or combine results. In code a `WorkflowNode`. | node (in UI text and docs), block |
| workflow run  | One execution of the published version of a workflow, with one result per step it reached. Table `workflow_runs`.            | execution, job, test run          |

## Background jobs

| Term       | Meaning                                                                                                                                                                    | _Avoid_                         |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| job outbox | Table `job_outbox`: BullMQ jobs written in the caller's database transaction with `enqueueInTx`, then sent to Redis by the outbox relay. The transactional outbox pattern. | outbox (unqualified), event log |

## Editing

| Term        | Meaning                                                                                                                             | _Avoid_                             |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| autosave    | Saving a form's edits without a save action: after a pause, at a max wait, and when the user leaves.                                | auto-save, sync, draft (for it)     |
| save status | What the user sees about an autosave: saved, saving, failed, blocked (edits the API would reject), or conflict (changed elsewhere). | sync state, save state              |
| record      | One item a list shows and a page opens by id: an agent, dataset, document, social post, workflow or task.                           | item, entity, resource (in UI code) |
| prefetch    | Loading a record's data before the user opens it, on hover or focus of its link. Code prefetching is Nuxt's.                        | preload (for data), warm-up         |
