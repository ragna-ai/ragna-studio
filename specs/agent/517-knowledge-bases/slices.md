---
type: slices
---

# Knowledge bases phase 1: slices

> Build plan for [prd.md](./prd.md) and [design.md](./design.md). Every slice follows AGENTS.md and
> loads the clean-code skill, plus tdd for `apps/api` and the packages it reaches.

Order: S1, then S2, then S3, then S4 and S5 in parallel, then S6. Each later slice starts from the
merged result of the earlier ones on `feat/517-knowledge-bases`.

## S1 Retrieval eval (done)

- **Owns:** `apps/worker/test/knowledge/eval/**`, `packages/knowledge` scaffold with only
  `engine/knowledge-engine.types.ts`, the `eval:knowledge` script.
- **Delivers:** the eval and `baseline.json` from the `legacy` wrapper (success signal, US-2.2).
  Done: 26 documents, 60 questions (paraphrases rewritten by Sven), embedding cache. Baseline
  `hit@8` 0.867, `mrr@8` 0.597; paraphrase `hit@8` 0.786, `mrr@8` 0.439.
- **After it:** Sven rewrites the paraphrase questions, then the baseline is re-run.

## S2 Schema and rename (done)

- **Owns:** `packages/database/src/schema/**`, `relations.ts`, repositories for knowledge bases,
  files, chunks and outbox, the `db:generate` migration, and the mechanical rename of every caller
  of the old repositories (`apps/api`, `apps/worker`, `packages/ai`). Behaviour stays the same.
- **Migration SQL:** steps 1 to 3 of design "Migration": create tables, one knowledge base per
  agent, rename with ids kept, fill `knowledge_base_id` and `workspace_id`, copy chunks as index
  version `legacy`. Old chunk table stays until the next release.
- **Also:** creating an agent creates its knowledge base in the same transaction, deleting an agent
  deletes it. Without this, new agents break between S2 and S4.
- **Contract for later slices:** table and repository names, the unsized `vector` column type
  (verify Drizzle first, custom type as fallback), the `index_version` column.
- **Delivers:** US-1.1 and US-1.3 (migration tests in `apps/worker/test/knowledge/`).
- **Shared resources:** owns `db:push` on the dev DB, `db:generate` and the `@repo/database`
  rebuild. Runs the full API and worker suites, since the rename touches both.

## S3 Core port and ragna engine (done)

- **Owns:** `packages/knowledge/src/engine/**` (registry, ragna engine: chunker, embedding
  profiles, hybrid search SQL, index versions), the in-memory fake engine, the conformance suite in
  `apps/worker/test/knowledge/contract/`, `EMBEDDING_PROFILE` and `KNOWLEDGE_ENGINE` in
  `@repo/config`, the `ragna` option in the eval runner.
- **Delivers:** US-2.1, US-3.1, US-3.2 (conformance), US-5.1, US-5.3 (config). Index version
  primitives (write to a version, read the active one, promote); the re-ingest run is S6. An eval run of `ragna` compared against `baseline.json`.
- **Shared resources:** owns the `@repo/knowledge` and `@repo/config` rebuilds.

## S4 Ingestion and outbox (done)

- **Owns:** `packages/knowledge/src/core/{knowledge-base,file,ingestion,outbox,reconcile}.service.ts`,
  the knowledge-file service and controller in `apps/api` (routes and web stay unchanged), queue
  names and DTOs in `@repo/queue`, the ingest processor and the relay and reconcile crons in
  `apps/worker`. Removes the old processor and the old chunker.
- **Delivers:** outbox in the same transaction as every write, states
  `pending → ingesting → ready | failed`, budgets and the 25-file limit per knowledge base, engine
  entries removed through the outbox when an agent is deleted.
- **Shared resources:** owns the `@repo/queue` rebuild.

## S5 Retrieval and tools (done)

- **Owns:** `packages/knowledge/src/core/retrieval.service.ts`,
  `packages/ai/src/tools/knowledge.tools.ts`, `knowledgeScope` in `AgentToolContext` and its callers
  (chat service, unattended agent, team executor), removal of `searchContextDocuments`.
- **Delivers:** US-2.3, US-3.3, US-3.4, US-4.1, US-4.2, US-4.3, US-1.2.
- **Shared resources:** owns the `@repo/ai` rebuild.
- **Contract with S4:** S4 owns the core services above, S5 only `retrieval.service.ts`. Both
  import repositories from S2 and never edit each other's files.

## S6 Index switch on upgrade, docs, final eval (done)

- **Owns:** the start-up check that moves an installation from `legacy` to the configured index
  version (design "Migration" step 4, reuses the S3 switch), `apps/docs` pages `agents/knowledge.mdx` and the self-hosting
  configuration page, the final eval report.
- **Delivers:** US-5.2: the re-ingest run into the target version and its promotion; search keeps
  working during the switch on a real upgrade; docs for citations,
  exact-term search and embedding profiles.
- **Shared resources:** runs the full API and worker suites and the eval.
