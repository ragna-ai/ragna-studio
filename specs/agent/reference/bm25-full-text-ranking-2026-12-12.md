---
type: reference
---

# BM25 for the full-text side of knowledge search (2026-12-12)

Research note: does the full-text side of hybrid search use BM25, and should it? Decided with Sven
on 2026-12-12: no BM25 extension for now. Follow-up measurement: #590. How the search works today:
[knowledge-search-explained.md](./knowledge-search-explained.md).

## What BM25 is

BM25 is the standard ranking function of keyword search, the default in Lucene, Elasticsearch,
OpenSearch and Solr. Per query word found in a document it adds:

```
IDF(word) × saturated term frequency × length normalization
```

- **IDF (inverse document frequency):** a word found in few documents counts more than one found in
  many. Needs statistics over the whole corpus.
- **Saturation (`k1`, typically 1.2):** a second occurrence helps, the twentieth barely does.
- **Length normalization (`b`, typically 0.75):** a match in a short document counts more than in a
  long one, relative to the average document length.

## What we use today

`ts_rank(search, plainto_tsquery('simple', query))` in `hybridSearchKnowledgeChunks`. It is not
BM25:

|                       | BM25                                    | Our `ts_rank`                                                   |
| --------------------- | --------------------------------------- | --------------------------------------------------------------- |
| Rare words weigh more | yes                                     | no: it scores one document at a time, without corpus statistics |
| Length normalization  | yes                                     | off: the default normalization flag 0 ignores length            |
| Query semantics       | usually OR, IDF keeps common words weak | AND: `plainto_tsquery` needs every word                         |

Two things soften the gap. AND means a chunk with only the common word doesn't match at all, so the
missing IDF only affects order among chunks that contain every word. And reciprocal rank fusion uses
only ranks, so the scale of `ts_rank` doesn't matter, only its order. The cost of AND: a long query
often matches no chunk, and the search falls back to vector only.

Core Postgres has no BM25. It takes an extension.

## Extensions

| Extension                  | Engine              | License          | Postgres    | Notes                                                 |
| -------------------------- | ------------------- | ---------------- | ----------- | ----------------------------------------------------- |
| pg_textsearch (Tiger Data) | C on Postgres pages | PostgreSQL       | 17, 18, 19  | 1.0 in March 2026. OR-only queries in 1.x. No phrases |
| pg_search (ParadeDB)       | Tantivy (Rust)      | AGPL-3.0         | 15 to 18    | Stores positions, phrase queries                      |
| VectorChord-bm25           | own index type      | AGPL-3.0 or ELv2 | not checked | Needs the pg_tokenizer extension                      |

pg_search and pg_textsearch can't share a database: both define a `bm25` access method. All of them
need `shared_preload_libraries`, so a server restart and a Postgres image that ships them.

## pg_textsearch against our requirements

- **Statistics per index, not per tenant.** IDF and average length come from every row the index
  covers: all organizations and, during an index switch, both index versions. Per partition when
  the table is partitioned, but a partition per knowledge base is not practical. A small knowledge
  base gets ranked by word statistics dominated by other organizations' documents. The README also
  notes that the statistics include rows hidden by row-level security, a frequency side channel. Our
  passages carry no scores, so the leak is hard to use, but it exists by design.
- **Tenant filter after scoring.** Other `WHERE` conditions are applied after scoring, with an
  internal batch that grows until the `LIMIT` is filled; or the planner pre-filters through a btree
  index and scores standalone.
- **Self-hosting.** Our stack runs on the stock `pgvector/pgvector` image. Every installation would
  need a custom image, and managed Postgres hosts may not allow the extension at all.
- **Speed.** Built for millions of rows. At about 3,000 chunks per knowledge base (the 5M-character
  limit) the whole hybrid query takes about 35 ms, next to 100 to 300 ms for the embedding call.
  No gain to expect.

## Decision

No BM25 extension for now. The shared statistics across tenants decide it; the self-hosting cost
adds to it. Revisit if an extension can scope statistics per tenant.

Two cheaper options stay open and need no extension (#590):

1. **OR semantics** with `ts_rank`: fixes the vector-only fallback on long queries.
2. **BM25 in SQL** with statistics computed over the searched knowledge bases only: real BM25
   ranking without cross-tenant statistics.

Both are measured with the retrieval eval before anything changes. Switching scoring and semantics
at once would hide which one helped.

## Sources

- [pg_textsearch README](https://github.com/timescale/pg_textsearch): statistics scope, filtering,
  `k1`/`b` options, row-level security caveat, license
- [Tiger Data: pg_textsearch 1.0](https://www.tigerdata.com/blog/pg-textsearch-bm25-full-text-search-postgres):
  installation, OR-only semantics, limitations, benchmarks against ParadeDB
- [PGXN: pg_search](https://www.pgxn.org/dist/pg_search/0.25.11/) and
  [Pigsty: pg_search](https://pigsty.io/ext/e/pg_search/)
- [Neon: pg_search vs pg_textsearch vs Lakebase Search](https://neon.com/faqs/pg-search-vs-pg-textsearch-vs-lakebase-search-bm25)
- [ParadeDB: Implementing BM25 in PostgreSQL](https://www.paradedb.com/learn/search-in-postgresql/bm25)
  and [Hybrid search in PostgreSQL, the missing manual](https://www.paradedb.com/blog/hybrid-search-in-postgresql-the-missing-manual)
- [Ahmet Zeybek: Hybrid search with pgvector got worse until I added BM25](https://zeybek.dev/blog/hybrid-search-in-postgres-measured)
- [PostgreSQL: Ranking search results](https://www.postgresql.org/docs/current/textsearch-controls.html#TEXTSEARCH-RANKING):
  `ts_rank` normalization flags
