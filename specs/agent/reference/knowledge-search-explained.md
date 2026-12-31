---
type: reference
---

# How knowledge search works

An introduction for engineers new to retrieval-augmented generation (RAG). It explains what the
`ragna` knowledge engine does between "a user uploads a file" and "the agent reads the right
paragraph". The decisions and their reasons are in
[517 design.md](../517-knowledge-bases/design.md#ingestion). How we measure the result is in the
[retrieval eval README](../../../apps/worker/test/knowledge/eval/README.md). Terms follow
[the glossary](../../glossary.md): a **chunk** is what we store, a **passage** is what search
returns.

## Why search at all

A language model only knows what is in its prompt. An agent's knowledge base can hold hundreds of
thousands of characters, far too much to send with every message. So RAG works in two steps:

1. **Retrieve:** find the few pieces of text that matter for this question.
2. **Generate:** put only those pieces into the prompt, and let the model answer from them.

The model can only answer as well as step 1 lets it. If the right paragraph is not retrieved, the
best model in the world can't use it. That is why retrieval gets its own eval.

Small knowledge bases skip search: below 30,000 characters in total, the agent gets every document
in its prompt. Above that, it calls the `searchKnowledge` tool.

## Step 1: cut documents into chunks

Search can't return a whole 50-page document, and it can't score one either: a long text is about
many things at once. So each file is cut into **chunks** of about 1,600 characters (roughly 400
tokens) when it is uploaded.

```
  Arbeitszeitgesetz.md
  # Arbeitszeitgesetz
  ## § 3 Arbeitszeit der Arbeitnehmer       ─▶ chunk 1   heading path: Arbeitszeitgesetz > § 3 ...
  Die werktägliche Arbeitszeit ...
  ## § 4 Ruhepausen                         ─▶ chunk 2   heading path: Arbeitszeitgesetz > § 4 ...
  Die Arbeit ist durch im Voraus ...
```

- The chunker (chunkdown) cuts along the Markdown structure: headings first, then paragraphs,
  then sentences. A chunk rarely ends mid-sentence.
- Each chunk keeps its **heading path**, the headings above it. A paragraph deep in § 4 still
  "knows" it is about breaks in the Arbeitszeitgesetz.
- Chunk size is a trade-off. Small chunks are precise but lose context. Large ones keep context
  but blur what they are about, and cost more prompt space. The research behind our size:
  [rag-chunking-research-2026-12-03.md](./rag-chunking-research-2026-12-03.md).

## Step 2: two ways to find a chunk

Every chunk is indexed twice, because there are two kinds of "matching".

### By meaning: embeddings and cosine distance

An **embedding model** turns a text into a vector: a list of 1,536 numbers (for OpenAI's
`text-embedding-3-small`). The model is trained so that texts with similar meaning get vectors that
point in similar directions.

```
          ▲
          │   "Urlaubsanspruch"  ●
          │                     ● "holiday entitlement"
          │
          │                                ● "SMTP port"
          └──────────────────────────────────▶
```

- We embed each chunk once, with its heading path in front, and store the vector in Postgres
  (pgvector).
- At search time, we embed the query with the same model and compare it with every chunk's vector.
- **Cosine distance** measures the angle between two vectors: 0 means same direction, larger means
  less alike. pgvector writes it as `embedding <=> query`.
- Strength: it finds paraphrases and works across languages. "how long is my holiday" can find the
  German § 3 BUrlG, though they share no word.
- Weakness: exact strings carry little meaning. `BROWSER_IDLE_CLOSE_AFTER`, an article number or
  "§ 14" look much like their neighbours, so the right chunk may rank 30th.

### By exact words: full-text search

Postgres full-text search splits each chunk into words (a `tsvector`, kept in the generated
`search` column) and finds chunks that contain the query's words. `ts_rank` scores how well a chunk
matches.

- We use the `simple` configuration: lowercase, split on spaces and punctuation, nothing else.
  Language-specific configurations would stem words ("Urlaubs" to "urlaub"), but our files mix
  German and English, and one stemmer would mangle the other language.
- Strength: exact terms. Codes, names and env vars are found reliably.
- Weakness: no meaning. "holiday" never finds "Urlaub", and without stemming "Urlaub" doesn't find
  "Urlaubs" either.
- **Every query word must appear.** `plainto_tsquery` joins the words with AND, and `simple` drops
  no stop words. A long query often matches no chunk at all. Then only the vector side contributes.
  Short queries of key terms get both signals.

## Step 3: merge the two lists with reciprocal rank fusion

Each search returns its best 50 candidates, ranked 1, 2, 3, ... Now we need one list. We can't add
the scores: a cosine distance of 0.31 and a `ts_rank` of 0.06 are on different scales, and neither
scale is stable between queries. **Reciprocal rank fusion (RRF)** avoids this by using only the
ranks:

```
score(chunk) = Σ 1 / (k + rank)      summed over the lists the chunk appears in, k = 60
```

| Chunk | Vector rank | Full-text rank | Score               |
| ----- | ----------- | -------------- | ------------------- |
| A     | 2           | 2              | 1/62 + 1/62 ≈ 0.032 |
| B     | 35          | 2              | 1/95 + 1/62 ≈ 0.027 |
| C     | 1           | not in list    | 1/61 ≈ 0.016        |
| D     | not in list | 1              | 1/61 ≈ 0.016        |

- **Agreement wins.** A chunk both searches like (A) beats the winner of one list (C, D).
- **Depth matters.** B ranks low by meaning but high by exact words, the typical exact-term case.
  It only competes because each list keeps 50 candidates, not 8. Why 50:
  [rag-chunking-research-2026-12-03.md](./rag-chunking-research-2026-12-03.md#how-many-candidates-should-hybrid-search-fuse-isnt-top-50-a-lot).
- **k flattens the top.** With k = 60, rank 1 scores only about 1.6% more than rank 2, so one
  list's winner can't dominate on its own. A small k would let it. 60 comes from the paper that
  introduced RRF (Cormack, Clarke and Büttcher, SIGIR 2009) and is the default in Elasticsearch and
  Azure AI Search. We haven't tuned it on our eval set.
- **Stable ties.** Equal scores (C and D) are ordered by file id and chunk index, so a re-run gives
  the same order.

The top 8 after fusion go on. The 50 per list never reach the model; they are only candidates. The
whole search, both lists and the fusion, is one SQL statement:
`hybridSearchKnowledgeChunks` in `packages/database/src/repositories/knowledge-chunk.repo.ts`.

## Step 4: from chunks to passages

The 8 chunks pass two more steps in `retrieveKnowledge` (`@repo/knowledge` core) before the agent
sees them:

1. **Authorize.** Drop every chunk whose file is not ready, not in the agent's scope or not in the
   workspace. The search never sees other knowledge bases: its first step already limits it to the
   agent's knowledge bases, and the scope comes from the agent's own row, never from the model. This
   check re-verifies each result against our own file table, so a bug in an engine's filter (ours
   or a future vendor's) can't leak a passage. It is the security boundary.
2. **Merge neighbours.** Chunks next to each other in the same file are joined into one passage.

The agent gets the passages with file name and heading path. If a passage is cut off, it calls
`readKnowledge` to read up to 3 chunks before and after it.

## What we don't do (yet)

These are common in RAG systems. Each one is added when the eval shows the need, not before.

- **Reranking:** a second model re-scores the top candidates against the query. Better order,
  more latency and cost.
- **Query rewriting:** a model rephrases or expands the query before search.
- **BM25 ranking:** the full-text side ranks with `ts_rank`, which has no IDF and no length
  normalization. BM25 extensions keep statistics across all tenants, so we passed on them:
  [bm25-full-text-ranking-2026-12-12.md](./bm25-full-text-ranking-2026-12-12.md).
- **Vector index (HNSW):** approximate search for large collections. One knowledge base holds a
  few thousand chunks, so an exact scan over all of them is fast enough and never misses.

## Further reading

- Cormack, Clarke and Büttcher, "Reciprocal Rank Fusion outperforms Condorcet and individual rank
  learning methods", SIGIR 2009.
- [Azure AI Search: hybrid search scoring (RRF)](https://learn.microsoft.com/en-us/azure/search/hybrid-search-ranking)
- [Anthropic: contextual retrieval](https://www.anthropic.com/news/contextual-retrieval), on why
  hybrid search and chunk context help.
- [PostgreSQL: full-text search](https://www.postgresql.org/docs/current/textsearch.html) and
  [pgvector](https://github.com/pgvector/pgvector).
