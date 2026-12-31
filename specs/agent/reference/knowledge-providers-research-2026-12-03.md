---
type: reference
---

# Knowledge providers: Azure, AWS and own pipeline (2026-12-03)

Research note for a shareable knowledge base that agents attach. It records what the all-in-one RAG
services offer and the direction agreed so far. Chunking and embedding basics are in
[rag-chunking-research-2026-12-03.md](./rag-chunking-research-2026-12-03.md). No PRD exists yet.
The future knowledge base PRD may supersede [agent-context-retrieval.md](../agent-context-retrieval.md).

## Direction agreed so far

- **Knowledge base as its own entity.** Workspace-scoped collection of files. Agents attach one or
  more. An expert agent is an agent with a knowledge base plus instructions to answer from it.
- **Two options for running it:** `ragna` (our own pipeline on Postgres) or one all-in-one external
  service (Azure AI Search, Amazon Bedrock Knowledge Bases). No mixed setups for now.
- **Chosen per installation** through config. Provider lookup sits behind one function that takes
  the organization, so choosing per organization later changes only that function.
- **Postgres stays the system of record** in every option: knowledge bases, documents, status,
  attach, agent version pins and permissions. Uploaded files stay in our storage. An external
  service holds only a derived index.
- **Security is checked in Postgres.** Every passage a provider returns is checked against the
  allowed documents (workspace, attached knowledge bases, pinned ids) before an agent sees it.

## Architecture agreed (2026-12-03)

Ports and adapters with a thick core and thin adapters. Input for the future `design.md`.

- **Core (one implementation):** knowledge bases, documents, attach, ingestion state machine
  (`pending → ingesting → ready | failed`), durable jobs, reconcile, limits, credits, agent version
  pins, and the authorization check on every returned passage.
- **Port `KnowledgeEngine`:** `startIngest`, `getIngestProgress`, `removeFile`, `retrieve`.
  Ingestion is async for every engine; ours reports done right away. Idempotent by our ids. Results
  are in ranked order with optional citations, never raw scores. Filters narrow the search, but the
  core's check in Postgres is the security boundary. No capability flags until the UI needs one.
- **Adapters:** `ragna` (built first), `azure-ai-search` and `aws-bedrock` (known, built on demand).
  Each maps vendor types to ours (anti-corruption layer). Vendor SDKs live only in their adapter, and
  only the configured adapter is loaded.
- **Consistency:** transactional outbox for ingest and remove jobs, a reconcile job for drift, files
  in our storage as the source of truth. Each document records its engine and external reference, so
  a switch builds the new index side by side.
- **Tests:** one conformance suite every adapter passes, plus an in-memory fake that passes it too.
- **Package:** new server-only `@repo/knowledge` with a subpath export per adapter. Its dependencies
  and boundary differ from `@repo/ai`.
- **Rejected:** fat adapters (lifecycle and security written three times), framework retrievers
  (LangChain, LlamaIndex: index-level only, no lifecycle or tenancy), a separate microservice (one
  more service for self-hosters; the module boundary keeps that door open).

### Refined later on 2026-12-03

- **One private knowledge base per agent.** The code is the general knowledge base model; unique
  constraints on the link table hold it at one-to-one. Unlimited mixing of knowledge bases per
  agent, and again per workflow, dilutes retrieval and makes answers hard to explain. Topics are
  combined by consulting another expert agent. Sharing stays a later decision.
- **Retrieval is a pair of tools**, `searchKnowledge` and `readKnowledge`, added automatically in
  search mode, not a user grant. The agent searches, reads around a hit and searches again. Query
  rewriting, intent classification and reranking can then go wherever they fit: in the core
  retrieval function behind the tools, or in an engine.

## Scenarios considered

| Scenario                   | Pipeline | Embeddings   | Index                   | Outcome                        |
| -------------------------- | -------- | ------------ | ----------------------- | ------------------------------ |
| a) All self-hosted         | ours     | any profile  | Postgres (pgvector)     | Default, built first           |
| b) All Azure or all AWS    | vendor   | vendor       | vendor                  | Built when a customer needs it |
| c) Ours with another index | ours     | any profile  | Meilisearch, Qdrant ... | Dropped: no feature gain       |
| d) Ours with Azure OpenAI  | ours     | Azure OpenAI | Postgres                | Just an embedding profile      |

Scenario c adds a service to run without adding a feature: hybrid search, filters and HNSW already
work in Postgres. It only pays off beyond pgvector's scale or for a customer who already runs
Elasticsearch or OpenSearch. Meilisearch does not chunk documents; it embeds (or takes our vectors)
and runs hybrid search.

## Azure AI Search

| Stage        | Offer                                                                                                                                             |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Get files    | Indexers pull from Blob Storage, SharePoint, OneLake, Azure SQL. Scheduled, pull-based                                                            |
| Parse, chunk | Skillsets: Text Split (fixed size, keeps sentences, free), Document Layout and Content Understanding (structure-aware, via Document Intelligence) |
| Embed        | Embedding skill (Azure OpenAI text-embedding-3 and others) plus a query vectorizer: "integrated vectorization"                                    |
| Search       | Hybrid with rank fusion. Optional semantic ranker (reranker), paid above a free monthly quota                                                     |
| Agent layer  | Agentic retrieval (Foundry IQ): knowledge bases with knowledge sources, query planning, cited answers, MCP endpoint                               |

- Pricing is fixed per search unit per month, billed with or without traffic: about $74 (Basic),
  $245 (S1).
- Index limits per tier: 15 (Basic), 50 (S1). One index per knowledge base does not scale for a
  multi-tenant product. Use one shared index with filters.
- Several parts are preview, and the docs disagree on current API versions. Not self-hostable.

## Amazon Bedrock Knowledge Bases

|              | Managed Knowledge Base (new)                                       | Customer-managed Knowledge Base                                                   |
| ------------ | ------------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| Parsing      | Built-in multimodal parser, OCR via Bedrock Data Automation        | Default text, a foundation model, or Data Automation                              |
| Chunking     | Managed                                                            | Fixed size (default 300 tokens, 10% overlap), hierarchical, semantic, or a Lambda |
| Embedding    | Managed                                                            | A Bedrock embedding model                                                         |
| Vector store | Managed                                                            | S3 Vectors, OpenSearch Serverless, Aurora pgvector, Pinecone, MongoDB, Redis      |
| Search       | Always hybrid, reranking on by default                             | Hybrid only on some stores. Others fall back to vector only without a warning     |
| Price        | About $5 per GB of raw data per month plus $1 per 1,000 retrievals | Per component. OpenSearch Serverless about $345 per month at zero traffic         |

Files come from S3. Ingestion is a sync job you start and poll. Retrieval uses the `Retrieve` API
with metadata filters. Agentic retrieval (query planning) costs extra. Prices come from
third-party summaries of the AWS pricing page (November 2026), not the page itself.

## Azure and AWS side by side

|                         | Azure AI Search                        | Bedrock Managed Knowledge Base   |
| ----------------------- | -------------------------------------- | -------------------------------- |
| Pricing                 | Fixed per search unit per month        | Per GB stored and per call       |
| Structure-aware parsing | Document Layout, Content Understanding | Built-in parser, Data Automation |
| Reranker                | Semantic ranker, paid add-on           | Included, on by default          |
| File source             | Blob Storage, SharePoint, OneLake      | S3                               |
| Ingestion               | Indexer runs, pull and scheduled       | Sync jobs, start and poll        |
| Agent layer             | Agentic retrieval, MCP endpoint        | Agentic retrieve                 |

Both follow the same shape: copy the file to the vendor's storage, start ingestion, poll its
status, retrieve with metadata filters. That shape is the candidate provider contract:
`ingestDocument`, `getIngestStatus`, `deleteDocument`, `retrieve`. Google's Vertex AI RAG Engine is
a likely third variant and has not been researched.

## Sources

- [Azure: integrated vectorization overview](https://learn.microsoft.com/en-us/azure/search/vector-search-integrated-vectorization)
  and [how-to](https://learn.microsoft.com/en-us/azure/search/search-how-to-integrated-vectorization)
- [Azure: chunk documents](https://learn.microsoft.com/en-us/azure/search/vector-search-how-to-chunk-documents)
  and [Document Layout skill](https://learn.microsoft.com/en-us/azure/search/search-how-to-semantic-chunking)
- [Azure: agentic retrieval overview](https://learn.microsoft.com/en-us/azure/search/agentic-retrieval-overview?tabs=quickstarts),
  [create a knowledge base](https://learn.microsoft.com/en-us/azure/search/agentic-retrieval-how-to-create-knowledge-base),
  [retrieve via API or MCP](https://learn.microsoft.com/en-us/azure/search/agentic-retrieval-how-to-retrieve),
  [Blob knowledge source](https://learn.microsoft.com/en-us/azure/search/agentic-knowledge-source-how-to-blob)
- [Azure AI Search pricing by tier (Activepieces)](https://www.activepieces.com/blog/azure-ai-search-pricing-costs-by-tier-2026-guide)
  and [limits and features (Developers Digest)](https://www.developersdigest.tech/vector-databases/azure-ai-search)
- [Bedrock: query a knowledge base](https://docs.aws.amazon.com/bedrock/latest/userguide/kb-test-retrieve.html)
- [Bedrock: managed knowledge base, a developer's take](https://builder.aws.com/content/3GSHEqVSuzVR0d8x4TJh2RWsXaE/amazon-bedrock-managed-knowledge-base-a-developers-take)
  and [production RAG guide](https://builder.aws.com/content/3KgbaoUm65gHyMogt7dL6GGt1xt/building-production-rag-on-amazon-bedrock-a-complete-guide)
- [Bedrock: retrieval quality engineering](https://hidekazu-konishi.com/entry/amazon_bedrock_knowledge_bases_retrieval_quality_engineering.html)
  and [RAG architecture guide](https://hidekazu-konishi.com/entry/amazon_bedrock_rag_architecture_guide.html)
- [Bedrock: managed vs customer-managed (Atlan)](https://atlan.com/know/ai-agent/aws/amazon-bedrock-knowledge-bases/)
  and [pricing explained (Caylent)](https://caylent.com/blog/amazon-bedrock-pricing-explained)
- [Meilisearch: AI-powered search](https://www.meilisearch.com/docs/capabilities/hybrid_search/getting_started),
  [building RAG](https://www.meilisearch.com/blog/how-to-build-rag),
  [user-provided embeddings, discussion #816](https://github.com/orgs/meilisearch/discussions/816)
