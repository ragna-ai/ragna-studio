# Knowledge bases phase 1: core, ragna engine, migration (PRD)

> **Status: implemented** (2026-12-04, PR #521). Issue #517, part of epic #516. Supersedes
> [agent-context-retrieval.md](../agent-context-retrieval.md).

Spec format: [v2](../../README.md#spec-formats)

Users build expert agents: one agent per topic that answers from a set of documents. Today every
agent owns its files, retrieval is vector-only, and answers don't say where they come from. This
PRD moves agent files into knowledge bases behind a replaceable knowledge engine, and makes
retrieval find exact terms and cite its sources. Each agent keeps exactly one private knowledge
base. The code is the general knowledge base model, so sharing stays a later decision, not a second
solution.

## Problem

- Retrieval is wired to agent-specific tables and one embedding API. A hosted service (Azure AI
  Search, Amazon Bedrock) can't take its place.
- Vector search misses exact terms: clause numbers, product codes, names.
- Chunks are embedded without their heading, so a passage loses its context ("notice period of
  3 months", but in which section?).
- Search results carry the document name only. Agents can't cite a section.
- Unattended task runs search the live files, not the approved version's files (#481).
- The embedding model is a constant. A self-hosted installation without OpenAI has no retrieval.

## Goals

- Every agent's files live in a knowledge base, with no visible change for users and no lost file.
- Agents find passages by meaning and by exact term, and cite document and section.
- Unattended runs use exactly the files that were approved.
- Operators pick the embedding model by config, including OpenAI-compatible local models.
- The retrieval engine can be replaced by an all-in-one service (#519, #520) without changing
  callers.
- Retrieval quality is measured, before and after every pipeline change.
- **Success signal:** hit rate at 8 on the retrieval eval rises significantly (paired test) over
  the baseline measured on today's pipeline, overall and for exact-term questions.
- **Result (2026-12-04): not met as written.** On the fair run (100 questions), hit@8 rose from
  0.860 to 0.920, but McNemar p = 0.18. Exact-term rose by one question out of 16. Today's pipeline
  already finds 86% of the answers, so hit@8 has little room to move. What ragna did show:
  mrr@8 rose from 0.603 to 0.747, 42% less text reaches the model, and no kind or language pair
  got worse. Shipped on that basis. Details:
  [retrieval-eval-results-2026-12-04.md](../reference/retrieval-eval-results-2026-12-04.md).
- **Next engines** (#519, #520) are measured on mrr@8 with a paired test, set before the run, and
  must not lose on hit@8.

## Non-goals

- Consulting another expert agent, MCP search, "answer only from knowledge" mode: phase 2 (#518).
- Knowledge base pages, sharing between agents, several knowledge bases per agent. Deferred until
  users ask for it (see Decisions).
- Query rewriting, intent classification, reranking. The retrieval pipeline has a place for them
  ([design.md](./design.md)); they come only if the eval set shows the need.
- Azure AI Search and Amazon Bedrock engines (#519, #520), and choosing the engine per
  organization. Built when a customer needs one.
- LLM-written context per chunk, OCR. Only if the eval set shows the need.
- Metering embedding spend: #449.

## User stories

Roles: workspace editor, workspace manager, platform admin. "User" means any signed-in user.

### US-1 Existing knowledge keeps working (P1)

As a workspace editor, I want my agents' files to keep working after the upgrade, so that nothing
breaks for agents already in use.

- **US-1.1** Given an agent with indexed files before the upgrade, when the upgrade has run, then
  the agent lists the same files with the same names, and its chats can search them.
- **US-1.2** Given an approved agent version from before the upgrade, when a task run starts, then
  it runs with the same files the version recorded.
- **US-1.3** Given an agent with a failed or processing file, when the upgrade has run, then the
  file keeps its status and can still be retried or deleted.

### US-2 Find exact terms (P1)

As a user chatting with an expert agent, I want it to find passages that contain an exact term, so
that questions about codes, clause numbers and names get answered.

- **US-2.1** Given a knowledge file containing a product code that appears nowhere else, when an
  agent searches for that code, then the passage with the code is among the results.
- **US-2.2** Given a question phrased in other words than the file ("holiday" vs "vacation"), when
  the agent searches, then the matching passage is among the results.
- **US-2.3** Given an agent whose files are still processing, when it searches, then it gets no
  results from those files and no error.

### US-3 Answers cite their source (P1)

As a user, I want the agent to say which document and section a passage comes from, so that I can
check the answer.

- **US-3.1** Given a Markdown or DOCX file with headings, when a passage from it is found, then the
  result names the document and the heading path of the passage.
- **US-3.2** Given a file without headings, when a passage from it is found, then the result names
  the document and no heading path.
- **US-3.3** Given a found passage, when the agent asks for its surroundings, then it gets the
  passages before and after it from the same document.
- **US-3.4** Given a request for passages of a document outside the agent's knowledge, when the
  agent asks for them, then it gets none and a message that the document is not available.

### US-4 Unattended runs use the approved files (P1)

As a workspace manager, I want approved agents to search only the files I approved, so that an
unattended run uses what I stood behind.

- **US-4.1** Given an approved agent version and a file added to the agent after approval, when a
  task run searches, then the new file is not in the results.
- **US-4.2** Given the same agent in a live chat, when it searches, then the new file is in the
  results.
- **US-4.3** Given a file of the approved version that was deleted since, when a task run searches,
  then the run continues with the remaining approved files.

### US-5 Choose the embedding model (P1)

As a platform admin running RAGNA Studio, I want to choose the embedding model by config, so that
retrieval works with the provider my installation uses.

- **US-5.1** Given an installation configured with a supported embedding profile, when a file is
  uploaded, then it is indexed with that profile and searchable.
- **US-5.2** Given an embedding profile change, when the re-index has finished, then search keeps
  working, and files stay searchable while the re-index runs.
- **US-5.3** Given a profile name the installation doesn't know, when the API or worker starts,
  then it refuses to start and names the setting.

## Testing

| Criterion | Level                       | Folder                                 |
| --------- | --------------------------- | -------------------------------------- |
| US-1.1    | worker (migration)          | `apps/worker/test/knowledge/`          |
| US-1.2    | API                         | `apps/api/test/task/`                  |
| US-1.3    | worker (migration)          | `apps/worker/test/knowledge/`          |
| US-2.1    | worker (engine conformance) | `apps/worker/test/knowledge/contract/` |
| US-2.2    | eval set                    | `apps/worker/test/knowledge/eval/`     |
| US-2.3    | API                         | `apps/api/test/agent/`                 |
| US-3.1    | worker (engine conformance) | `apps/worker/test/knowledge/contract/` |
| US-3.2    | worker (engine conformance) | `apps/worker/test/knowledge/contract/` |
| US-3.3    | API                         | `apps/api/test/agent/`                 |
| US-3.4    | API                         | `apps/api/test/agent/`                 |
| US-4.1    | API                         | `apps/api/test/task/`                  |
| US-4.2    | API                         | `apps/api/test/chat/`                  |
| US-4.3    | API                         | `apps/api/test/task/`                  |
| US-5.1    | worker                      | `apps/worker/test/knowledge/`          |
| US-5.2    | worker                      | `apps/worker/test/knowledge/`          |
| US-5.3    | API and worker (config)     | `apps/api/test/config/`                |

The retrieval eval behind US-2.2 and the success signal is built first and measures today's
pipeline as the baseline. See [design.md](./design.md#retrieval-eval).

## Standards checklist

- **Deletion:** hard delete. Deleting a knowledge file removes its chunks and engine entries
  through the outbox; deleting an agent deletes its private knowledge base. Files in storage are
  removed as today.
- **Retention:** chunks and engine entries are derived data. They live as long as their file.
- **Erasure:** knowledge files belong to the workspace, not a person. Workspace and organization
  purge remove them.
- **Docs:** `apps/docs/.../agents/knowledge.mdx` (citations, exact-term search) and the
  self-hosting pages (embedding profile settings).

## Decisions

**One private knowledge base per agent, built on the general model.** Every agent has exactly one
knowledge base, invisible as such in the UI. The tables allow many-to-many; unique constraints on
the link table hold it at one-to-one. Sharing later drops a constraint instead of migrating data.
Unlimited mixing of knowledge bases, per agent and again per workflow, dilutes retrieval and makes
answers hard to explain. Topics are combined by consulting another expert agent (#518). Lost:
sharing now, and a plain `agent_id` column on knowledge bases, which is simpler today but needs a
data migration to open up.

**Retrieval is a pair of tools, not a grant.** An agent in search mode gets `searchKnowledge` and
`readKnowledge` automatically. A user toggle could switch knowledge on without its tools. With
small search and read steps the agent can search, read around a hit and search again on its own.
Query rewriting, intent classification and reranking slot into the core pipeline behind the same
tools later. Lost: one tool with a fixed retrieval strategy, and a sub-agent inside the tool for
now.

**Thick core, thin engine adapters.** Lifecycle, jobs, pins, limits and the authorization check
live once in the core. An engine only ingests, reports progress, removes and retrieves. Fat
adapters would repeat the security check per vendor. Details in [design.md](./design.md).

**Engine per installation, not per organization.** One config value picks the engine. Lookup goes
through one function that takes the organization, so per-organization choice later changes that
function only.

**Pins hold file ids, not content.** As in the agent lock PRD (#462). A replaced file keeps its id,
so an approved version sees the new content. A deleted file drops out of the pinned set (US-4.3).

## Open questions

None.
