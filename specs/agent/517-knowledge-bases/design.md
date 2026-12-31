---
type: design
status: implemented
status_date: 2026-12-04
---

# Knowledge bases phase 1: design

> PR #521. Issue #517. Requirements in [prd.md](./prd.md). Research in
> [rag-chunking-research](../reference/rag-chunking-research-2026-12-03.md) and
> [knowledge-providers-research](../reference/knowledge-providers-research-2026-12-03.md).

## Overview

Ports and adapters with a thick core and thin engine adapters.

```
apps/api, apps/worker, @repo/ai tools
        │
        ▼
@repo/knowledge core ── knowledge bases, documents, ingestion state, pins, authorization
        │  port: KnowledgeEngine
        ▼
ragna adapter (built) ── chunk, embed, Postgres hybrid search
azure-ai-search, aws-bedrock (#519, #520, later)
```

- The core owns everything that behaves the same for every engine. It exists once.
- An adapter only ingests, reports progress, removes and retrieves. It maps vendor types to ours.
- Postgres is the system of record. Files stay in our storage. An engine holds a derived index that
  can always be rebuilt from the files.

## Package

New server-only package `@repo/knowledge` (scaffold with `pnpm gen package`). It has its own
dependencies (vendor SDKs later) and is never imported by the web.

```
packages/knowledge/src/
  core/        knowledge-base.service.ts, file.service.ts, ingestion.service.ts,
               retrieval.service.ts, reconcile.service.ts
  engine/      knowledge-engine.types.ts (the port), index.ts (registry)
    ragna/     ragna-knowledge-engine.ts, chunker.ts, embedding-profiles.ts, search.ts
  index.ts
```

One `engine/` folder holds the port, the registry and one subfolder per adapter. Each adapter's
main file is `<id>-knowledge-engine.ts` and exports `create<Id>KnowledgeEngine`. Subpath exports:
`.` (core), `./engine/ragna`. Later engines get their own subpath, so a ragna
installation never loads a vendor SDK. Tables and repositories stay in `@repo/database` as today.
The search and read tools stay in `@repo/ai/tools` and call the core.

## Data model

| Table                      | Columns (new or changed)                                                                                                                                                                     |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `knowledge_bases`          | `id`, `workspace_id`, `name`, timestamps                                                                                                                                                     |
| `agent_knowledge_bases`    | `agent_id` **unique**, `knowledge_base_id` **unique**, `workspace_id`; composite FKs on workspace                                                                                            |
| `knowledge_files`          | renamed from `agent_context_documents`, same ids. `agent_id` → `knowledge_base_id`, plus `workspace_id`, `content_hash`, `engine`, `engine_ref`. Status gains `ingesting`                    |
| `knowledge_chunks`         | ragna engine only. `knowledge_base_id`, `file_id`, `chunk_index`, `heading_path text[]`, `content`, `embedding vector` (no fixed dimensions), `index_version`, `search tsvector` (generated) |
| `knowledge_index_versions` | `id` (profile id + chunker version, e.g. `openai-small@2`), `state` (`active`, `target`, `retired`), timestamps; at most one `active` and one `target` (partial unique indexes)              |

- The two unique constraints hold one knowledge base per agent and one agent per knowledge base.
  Sharing later drops `unique(knowledge_base_id)`. Several per agent drops `unique(agent_id)`.
- Every agent gets its knowledge base on create, in the same transaction. Deleting the agent
  deletes it, and the outbox removes its engine entries.
- Jobs go through the shared `job_outbox` table, not a knowledge table. It is generic: any
  feature can write a BullMQ job in its own transaction. Research and the relay rules:
  [transactional-outbox-research-2026-12-04.md](../../database/reference/transactional-outbox-research-2026-12-04.md).
- `agent_versions.knowledge_document_ids` keeps its name: renaming a column on immutable version
  rows buys nothing. The ids survive the table rename. New code says "file" everywhere.
- `knowledge_index_versions` is ragna-engine state: which index version search reads and which one
  a switch is building. The migration inserts `legacy` as `active`.
- Register every new table in `relations.ts`.
- `embedding` has no fixed dimensions, so two index versions can live side by side. An HNSW index
  later uses pgvector's expression and partial index per version
  (`(embedding::vector(1024)) ... WHERE index_version = '...'`). Verify the Drizzle column type for
  an unsized `vector` first; a small custom type is the fallback.

## The port

```ts
interface KnowledgeEngine {
  startIngest(input: IngestInput): Promise<IngestProgress>;
  getIngestProgress(ref: EngineFileRef): Promise<IngestProgress>;
  removeFile(ref: EngineFileRef): Promise<void>;
  listIndexedFiles(knowledgeBaseId: string): Promise<IndexedFile[]>;
  retrieve(input: RetrieveInput): Promise<KnowledgePassage[]>;
  readPassages(input: ReadPassagesInput): Promise<KnowledgePassage[]>;
}

interface IngestInput {
  workspaceId: string;
  knowledgeBaseId: string;
  fileId: string;
  name: string;
  mimeType: string;
  readFile: () => Promise<Buffer>;
  readText: () => Promise<string>;
}

type IngestProgress =
  | { state: 'done'; engineRef: string }
  | { state: 'running'; engineRef: string }
  | { state: 'failed'; reason: string };

interface RetrieveInput {
  workspaceId: string;
  knowledgeBaseIds: string[];
  fileIds?: string[];
  query: string;
  limit: number;
}

interface KnowledgePassage {
  fileId: string;
  position: number;
  content: string;
  headingPath: string[];
}

type EngineFileRef = string;

interface IndexedFile {
  fileId: string;
  engineRef: EngineFileRef;
}
```

Rules every adapter follows (checked by the conformance suite):

- **Idempotent by our ids.** Ingesting the same document twice replaces it. Removing a missing
  document succeeds.
- **Async for all.** `ragna` returns `done` from `startIngest`. Vendors return `running`, and the
  core polls `getIngestProgress` with delayed jobs.
- **Ranked order, no scores.** Scores are not comparable between engines.
- **Filters narrow, they don't authorize.** See Retrieval.

Registry: `knowledgeEngineIdSchema = z.enum(['ragna'])` and
`Record<KnowledgeEngineId, (options) => KnowledgeEngine>`. `getKnowledgeEngine(organizationId)`
reads `KNOWLEDGE_ENGINE` from `@repo/config` today; per-organization choice changes only this
function.

## Ingestion

```
API write ─ tx: document row + outbox row ─▶ relay ─▶ ingest job ─▶ engine.startIngest
                                                         │ running: delayed job ─▶ getIngestProgress
                                                         ▼ done
                                              tx: status ready, engine_ref
```

- **Transactional outbox.** Upload, replace, retry and delete write the document change and their
  job to the shared `job_outbox` (`enqueueInTx` in `@repo/queue`) in one transaction. The API relays right after commit (best effort). A worker cron
  relays leftovers every 30 seconds. One job per document id, so retries never run twice at once.
- **States:** `pending → ingesting → ready | failed`. The budget check (500k chars per file, 5M per
  knowledge base) and the 25-file limit move from the agent to the knowledge base unchanged.
- **Reconcile cron** (nightly): compares ready documents with `listIndexedFiles` per knowledge
  base. Missing entries are re-ingested, unknown entries removed. It also re-queues files that
  have been `pending` or `ingesting` for more than an hour.
- `content_hash` skips the engine call when a retry or replace brings the same bytes.

### When a job goes missing or hangs

The database commit and the Redis enqueue are two systems without a shared transaction. Each
failure has one safety net:

| Failure                                                   | Safety net                                     |
| --------------------------------------------------------- | ---------------------------------------------- |
| Enqueue fails or the process stops after the commit       | outbox relay cron, within 30 seconds           |
| Job lost in Redis (restart without persistence, eviction) | stuck-file sweep in reconcile, after one hour  |
| Hosted engine's delayed progress check lost               | stuck-file sweep in reconcile, after one hour  |
| Worker crashes mid-job                                    | BullMQ stalled-job detection re-runs the job   |
| Engine call hangs (provider never answers)                | deadline of 10 minutes per file, then `failed` |

- **Why an outbox and not only a sweep.** A sweep finds rows still in `pending`. A delete leaves no
  row to find, so deleted content would stay searchable (or in a vendor index) until the nightly
  reconcile. The outbox stores the intent in the delete's own transaction. Uploads use the same
  relay, so there is one mechanism, and a short Redis outage delays an upload instead of failing
  it.
- **Why a deadline of our own.** BullMQ 6 has no job timeout option (Bull 3 had one). A hung call
  keeps the worker alive and its job lock renewed, so stalled-job detection never fires and the
  call would hold the queue slot forever. BullMQ passes an `AbortSignal` to the processor; we
  combine it with `AbortSignal.timeout` and pass it down to the embedding calls.
- **Why 10 minutes.** It covers the whole engine call for one file, including the AI SDK retries,
  not one batch. The slowest real case is a 500k-character file on a local `openai-compatible`
  model on CPU. The deadline only has to catch a call that never returns, so it sits well above
  any real run. The index switch uses the same deadline per file.
- **Why one hour for stuck files.** Real ingestion takes seconds to minutes. Re-queueing a file
  that still runs is harmless, since ingest jobs are deduplicated per file.

## Ragna engine

**Chunker** (`chunkMarkdown()`, replaces `agent-context-chunker.ts`). Why `chunkdown` and what lost:
[chunker-library-choice-2026-12-04.md](../reference/chunker-library-choice-2026-12-04.md).

1. Extraction already returns Markdown for every format (`toMarkdownBytes` in `@repo/media`).
2. `chunkdown` parses the Markdown into a tree and splits top-down: whole sections where they fit,
   children of a section that is too big, scored boundaries inside a single oversized node.
3. Target about 400 tokens, with `maxOverflowRatio` 1.5 to keep whole units. No overlap; the core
   merges adjacent passages instead.
4. One passage per heading section: the adapter splits packed chunks at inner headings. Heading
   path = `chunkdown`'s breadcrumbs plus the section's own heading chain.
5. Embedded text is `heading path + content`. Stored `content` stays the plain passage.

**Embedding profiles** (the one inner seam, all variants known):

```ts
embeddingProfileIdSchema = z.enum(['openai', 'mistral', 'openai-compatible']);
```

`openai-compatible` also covers Azure OpenAI through its OpenAI-compatible v1 endpoint, so no Azure
SDK is added now. `@repo/knowledge` calls the AI SDK providers itself and never imports `@repo/ai`:
the tools in `@repo/ai` import `@repo/knowledge`, so the other direction would be a cycle.
`readText` gives the engine the text the core already extracted (the core needs it for the
inject-or-search threshold and the budgets). Vendor engines use `readFile`.

Each profile names provider, model, dimensions and optional query and document prefixes, so query
and document embedding can differ. `openai-compatible` (Ollama, LM Studio, vLLM) reads model and
dimensions from config. Config: `EMBEDDING_PROFILE` plus the provider's existing keys. An unknown
profile fails config validation at start (US-5.3).

**Index versions.** `index_version` = profile id, model, dimensions and chunker version (for
example `openai:text-embedding-3-small:1536:c2`). Engine state holds the
`active` and, during a switch, the `target` version. A switch re-ingests every document into the
target while search keeps reading the active version. When all documents are done, target becomes
active and old rows are deleted (US-5.2). This is ragna-internal: vendor engines manage their own
embeddings. A file uploaded during a switch is written to the target version only, so it becomes
searchable when the switch completes.

**Search** (one SQL statement per query):

- Vector: the 50 nearest chunks by cosine distance, within the knowledge bases and the active index
  version.
- Full text: the 50 best chunks by `ts_rank` on the generated `search` column (`simple`
  configuration, since files mix German and English).
- Fuse both lists with reciprocal rank fusion (k = 60). Only the top `limit` (8) reach the agent.
- The 50 per list are fusion candidates, never sent to the model. Depth lets a chunk that ranks low
  in one list but high in the other still reach the top 8, which is the exact-term case. 50 follows
  common practice (Azure AI Search feeds 50 vector matches to its reranker, Elastic's hybrid
  examples use 50) and is the minimum a later reranker needs. The exact scan scores every chunk
  anyway, so depth costs almost nothing. Both numbers are constants next to the search, tuned with
  the eval set.
- Exact scan, no vector index: one knowledge base holds at most a few thousand chunks.

How the two lists are fused, with worked examples and an introduction for newcomers to RAG:
[knowledge-search-explained.md](../reference/knowledge-search-explained.md).

## Retrieval and tools

`retrieveKnowledge({ scope, query })` in the core, one plain function with named steps:

1. Resolve the scope: the agent's knowledge base, and for unattended runs the version's document
   ids (US-4).
2. `engine.retrieve(...)`.
3. **Authorize:** drop every passage whose document is not ready, not in the scope or not in the
   workspace, checked in one Postgres query. This is the security boundary.
4. Merge neighbouring passages and remove overlap duplicates, generically: the longest end of one
   passage that starts the next. Ragna writes no overlap, so for ragna this only joins neighbours;
   vendor engines write their own overlap.

Query rewriting, intent classification and reranking slot in before step 2 or after step 4. Each
becomes a step in this function when the eval set shows the need. No stage abstraction until the
second one exists.

Tools in `@repo/ai/tools/knowledge.tools.ts`, added automatically in search mode, not a grant:

| Tool              | Input                                              | Output                                                  |
| ----------------- | -------------------------------------------------- | ------------------------------------------------------- |
| `searchKnowledge` | `{ query }`                                        | passages with document id, name, heading path, position |
| `readKnowledge`   | `{ fileId, position, before, after }` (max 3 each) | the passages around it, same shape                      |

- Flat `z.object` inputs. Output capped like every tool (#309).
- `AgentToolContext.retrievalMode` becomes `knowledgeScope`: knowledge base ids and optional
  pinned document ids. Task runs pass the approved version's ids. The model never sees them.
- The inject-or-search threshold (30,000 chars) stays in `buildAgentInstructions`. The document
  index in the prompt names `searchKnowledge`.
- `searchContextDocuments` is removed. Chats that called it keep their history; the tool name only
  appears in old messages.

## Migration

One `db:generate` migration, then the index switch:

1. Create `knowledge_bases` and `agent_knowledge_bases`. One knowledge base per agent, named after
   the agent.
2. Rename `agent_context_documents` to `knowledge_files`, keep ids, fill `knowledge_base_id`
   and `workspace_id`.
3. Copy `agent_context_document_chunks` into `knowledge_chunks` as index version `legacy`, marked
   active. Search works from the first minute.
4. On start, the worker sees that the configured index version differs from the active one
   (`legacy`) and starts the switch from "Index versions". No manual step and no extra script:
   the upgrade is the same path as an embedding profile change (US-5.2). Search reads `legacy`
   until the switch completes, then `legacy` rows are deleted.
5. Drop `agent_context_document_chunks` in the next release. Done in v0.13.1 (#531).

**The switch run.** A one-time backfill, not a cron. On start the worker queues one job with the
fixed id `reindex-<hash of the version>`, so several worker replicas give one run. The job runs on its own
queue (concurrency 1), so uploads don't wait behind it.

- It builds the target from each ready file's stored text. File rows are never touched, so files
  stay `ready` and searchable. The normal ingestion path would set them to `pending`.
- A write is skipped when the file changed meanwhile (no longer `ready`, or a new storage key).
  Normal ingestion then writes the target rows itself.
- It promotes only when every ready file with text has target rows and no file is `pending` or
  `ingesting`. Otherwise the job throws and BullMQ retries it: 10 attempts, exponential backoff
  from 60 s, about 17 hours. After that the next worker start resumes, skipping finished files.
- A target that isn't the configured version (the profile changed twice) is retired first.
- While a target exists, reconcile skips its lost and unknown checks: files uploaded during the
  switch live only in the target and would look lost. The stuck-file sweep still runs, since a
  stuck file blocks promotion.

## Extension points

- **Axis:** the knowledge engine. Contract `KnowledgeEngine`.
- **Known variants:** `ragna` (#517), `azure-ai-search` (#519), `aws-bedrock` (#520).
- **Adding one:** an adapter in `engine/<id>/`, the id in `knowledgeEngineIdSchema`, its registry
  entry, its config keys in `@repo/config`, a subpath export, and a run of the conformance suite.
  No caller changes.
- **Inner axis:** embedding profiles in the ragna engine. Adding one is an enum value and a profile
  entry.
- **Fakes:** an in-memory engine that passes the conformance suite, for core and API tests. The
  ragna engine runs the suite against real Postgres with a deterministic fake embedder.
- **Packages considered:** LangChain and LlamaIndex retrievers abstract the index only, not
  ingestion lifecycle or tenancy. Rejected. For chunking, `chunkdown` was picked over LangChain's splitters,
  `@chonkiejs/core` and our own parser (see the chunker note). Vendor SDKs are chosen with the dependency-choice skill
  in #519 and #520.
- **Per-organization engines later:** a `remove` job runs after the knowledge base may be gone,
  so it can't look up the organization. It uses the installation's engine today. Choosing engines
  per organization needs an organization id in the `remove` job data first.
- **Not abstracted:** retrieval steps (one function until a second optional step exists), the
  chunker (one implementation), engine choice per organization (one function to change later).

## Test layout

- `apps/worker/test/knowledge/contract/`: conformance suite, run for the ragna engine and the fake.
- `apps/worker/test/knowledge/`: chunker, ingestion, outbox relay, reconcile, index version switch,
  migration script.
- `apps/worker/test/knowledge/eval/`: the retrieval eval, see below.
- `apps/api/test/agent/` and `apps/api/test/task/`: tools, scope, pins, authorization.

## Retrieval eval

How to run it and change its inputs: [the eval README](../../../apps/worker/test/knowledge/eval/README.md).

Built first, before any pipeline change, so today's pipeline gives the baseline. Research and
sources: [retrieval-eval-research-2026-12-04.md](../reference/retrieval-eval-research-2026-12-04.md).

- **Corpus:** 27 documents, about 570k characters (all of `apps/docs` is about 220k; 26 documents and 400k until 2026-12-12), committed under `apps/worker/test/knowledge/eval/corpus/`, with a
  `manifest.json` naming each file's language. Only texts we may redistribute: English from our own
  docs (`apps/docs`) and the Commission's Article 50 guidelines (CC BY 4.0, PDF extraction left
  unedited), German from federal laws (official works, § 5 UrhG). Separate documents per
  language, never translations of each other. Headings, at least one table, product codes and
  clause numbers. Same-topic distractors (several labour laws, many docs pages), so 8 passages are
  a small share of the corpus as in a real knowledge base. With 8 documents and about 70 chunks,
  today's pipeline already reached `hit@8` 0.98.
- **Questions:** 120 in `questions.json` (60 until 2026-12-04, 100 until 2026-12-12), each `{ id, kind, language, question, answers }`. `kind`
  is `paraphrase`, `exact-term`, `section` or `cross-language`. `answers` lists one or more short
  text spans (one sentence at most); `section` questions may need several. Balanced over DE to DE,
  EN to EN, DE to EN and EN to DE. A model may draft them; a person rewrites every `paraphrase`
  question without looking at the passage, short like an agent's search query. Results per
  round: [retrieval-eval-results-2026-12-04.md](../reference/retrieval-eval-results-2026-12-04.md).
- **Hit:** a returned passage that contains a span (whitespace-normalised). Labels never name chunk
  ids, so they stay valid when the chunker changes. The runner stops on load when a span is not
  found exactly once in the corpus.
- **Metrics:** `hit@8` (primary), `recall@8` over all spans of a question, `mrr@8`, and characters
  returned per question as a cost guard. Overall, per kind and per language pair. `mrr@8` is read
  next to `hit@8`: today's pipeline often finds the passage but ranks it low.
- **Report:** JSON plus a short table on stdout. It holds per-question results, the embedding model
  id and a hash of corpus and questions. Every miss prints the top passages, so a person can add a
  valid second span instead of blaming the retriever.
- **Compare:** `--compare <report>` lists the questions that flipped and an exact McNemar p-value
  on `hit@8`. Only reports with the same hash compare. A change ships when it shows no significant
  drop and any per-kind or per-language drop is explained. If thresholds or weights are ever tuned
  on the set, a holdout part is kept out of the tuning.
- **Runner:** ingests the corpus into a fresh knowledge base through the `KnowledgeEngine` port,
  asks every question through `retrieve`, scores. The same runner later compares Azure and AWS.
  Our own code: Ragas and DeepEval are Python, promptfoo is far larger than the few dozen lines of
  metrics we need. Metric names follow Ragas and BEIR.
- **Baseline:** a throwaway `legacy` engine wraps today's chunker, embedding call and cosine search
  behind the port, in memory. Its report is committed as `baseline.json`, then the wrapper is
  deleted with the old code.
- **Running it:** `pnpm --filter @repo/worker eval:knowledge`, with a real embedding key. The
  script is the opt-in; not in CI. A run costs cents.
- **Embedding cache:** embeddings are cached on disk by model id and text (gitignored). OpenAI
  embeddings jitter slightly between calls (`mrr@8` moved by 0.003 with nothing changed), so
  without the cache a borderline question could flip on its own. With it, a re-run of unchanged
  inputs is identical and free. `--no-cache` bypasses it.
- **Not here:** answer checks (searched before answering, read around the hit, cited source holds
  the span). They join the tool-use eval #310 and reuse this corpus and its spans.
