---
type: reference
---

# RAG chunking and embeddings: terms and state of the art (2026-12-03)

Research note for agent context retrieval. It defines the words we use, summarises current methods,
and compares them with what we built in [agent-context-retrieval.md](../agent-context-retrieval.md).
It does not replace that PRD. Any change it suggests needs its own issue.
Hosted alternatives (Azure AI Search, Amazon Bedrock) are in
[knowledge-providers-research-2026-12-03.md](./knowledge-providers-research-2026-12-03.md).

## Terms

The libraries mix the words. LangChain's `TextSplitter` docstring says "splitting text into chunks".
LlamaIndex calls a chunk a _node_ and treats a text splitter as one kind of node parser. We keep
them apart:

| Term     | Meaning                                                                                      |
| -------- | -------------------------------------------------------------------------------------------- |
| split    | The operation: cut text at a separator (blank line, sentence end, a size). Gives segments.   |
| segment  | One piece from a split. Temporary, never stored or embedded on its own.                      |
| chunk    | The stored retrieval unit: text, position, one embedding. Built from one or more segments.   |
| chunking | The whole strategy: split, merge segments up to a target size, resize, overlap, add context. |

How segments and chunks relate:

- **Many segments, one chunk.** Small segments are merged until the next one would pass the target
  size. This is the normal case (LangChain `_merge_splits`, our `packSegmentsIntoChunks`).
- **One segment, many chunks.** A segment over the size limit is split again with a finer separator.
  LangChain keeps an oversized last-resort segment as one chunk and logs a warning.
- **One segment, two chunks.** Overlap repeats the end of one chunk at the start of the next.
  LangChain overlaps whole segments. We overlap a fixed number of characters.

With late chunking (below), the boundaries are applied to token embeddings, not to text. That is
the clearest case where chunking is more than splitting.

## Chunking methods

| Method                     | How it cuts                                                 | Evidence                         |
| -------------------------- | ----------------------------------------------------------- | -------------------------------- |
| Fixed size                 | Every N tokens, with overlap                                | Strong baseline                  |
| Recursive                  | Separators in order (paragraph, line, sentence), then merge | Recommended default              |
| Structure-aware            | Markdown headings, HTML, code syntax tree, tables           | Best for well-structured input   |
| Semantic                   | Cut where embedding similarity between sentences drops      | Mixed. 10 to 50 times slower     |
| Hierarchical, parent-child | Several sizes. Search the small chunk, return its parent    | Common pattern, no clear numbers |
| Sentence window            | One sentence per chunk, neighbours kept in metadata         | LlamaIndex pattern               |
| LLM-chosen boundaries      | A model picks where to cut                                  | Expensive, niche                 |

Benchmark findings, with caveats:

- A February 2026 benchmark on academic papers ranked recursive 512-token chunks first of 7
  strategies (69% answer accuracy). Semantic chunking scored 54%, with fragments averaging
  43 tokens. Many blogs repeat this one benchmark, and they disagree on who ran it.
- Chroma measured higher recall for semantic chunking (91.9% against 85 to 89%). Finding the right
  text is not the same as a correct answer.
- Qu et al. (2025) found fixed 200-word chunks match or beat semantic chunking on real datasets.
- Common advice: recursive at about 512 tokens with 10 to 20% overlap. Test 2 or 3 strategies on
  your own documents.

## Chunks with document context

A chunk that says "its population is 3.85 million" no longer says whose. Three current fixes:

1. **Contextual Retrieval (Anthropic).** An LLM writes a short context line for each chunk. It is
   prepended before embedding and before keyword (BM25) indexing. Reported top-20 retrieval
   failures: 35% fewer with contextual embeddings, 49% with contextual BM25, 67% with a reranker.
   Cost: one LLM call per chunk, cheap with prompt caching.
2. **Late chunking (Jina, arXiv 2409.04701).** A long-context model embeds the whole document per
   token. The token embeddings are then cut at chunk boundaries and pooled. No LLM call, no
   training. Gains are small but consistent, largest for small chunks.
3. **Contextual chunk embedding models** such as voyage-context-3. All chunks of one document go in
   one request (up to 32k tokens) and each chunk vector reflects the whole document. Voyage reports
   7 to 23% better retrieval and less sensitivity to chunk size.

## Embedding models (MTEB, November 2026)

- **Open weights:** Microsoft Harrier-OSS v1 27B leads multilingual MTEB v2 (mean 74.27,
  retrieval 78.27). Qwen3-Embedding 4B and 8B (Apache 2.0) are the practical open choice.
- **APIs:** voyage-4-large leads the retrieval-only RTEB board. gemini-embedding-001 scores 67.71
  on retrieval. OpenAI text-embedding-3-large scores 59.32. Our text-embedding-3-small is the
  smaller model of that older family.
- Scores depend on the leaderboard version (v1 or v2, English or multilingual). Several 2026 models
  have no score yet. Rank does not predict results on our documents.

## Compared with what we built

[agent-context-retrieval.md](../agent-context-retrieval.md) and
`apps/worker/src/processors/agent-context-chunker.ts`:

| Topic      | Ours                                                     | Research says                                |
| ---------- | -------------------------------------------------------- | -------------------------------------------- |
| Method     | Recursive: paragraphs, then sentences, then a hard split | Matches the recommended default              |
| Size       | 1,500 chars target (about 375 tokens), 2,000 max segment | Within the usual 200 to 512 token range      |
| Overlap    | Last 200 chars of the previous chunk (about 13%)         | Within 10 to 20%                             |
| Context    | None: no document name or heading in the embedded text   | The biggest measured gains come from here    |
| Search     | Vector only, top 8, no reranker                          | Hybrid search plus reranking adds measurably |
| Embeddings | text-embedding-3-small, 1536 dimensions                  | Well behind current API and open models      |

The PRD's decisions still hold: deterministic chunking, pgvector, one fixed model. Hybrid search and
reranking are already listed there as non-goals that the table is ready for. This research adds
contextual chunks and a newer embedding model as candidates. Ranked by likely effect for the cost:

1. Hybrid search (Postgres full-text search plus rank fusion), as the PRD already planned.
2. Context in each chunk: the heading path, or one LLM-written context line per chunk (Contextual
   Retrieval). Not the filename, see
   [Where does the document name come from?](#where-does-the-document-name-come-from).
3. A newer embedding model, picked with the planned ONNX switch. Same re-embed path.

A first version of this list put "prepend the document name" first. It was dropped after checking
where the name comes from.

Small chunker details seen while comparing (not bugs that lose text):

- The overlap is a raw character slice. It can start mid-word, and it is glued to the next chunk
  without a space or line break.
- A paragraph between 1,500 and 2,000 chars becomes one chunk above the 1,500 target.

## Questions and answers

Questions from the review session on 2026-12-03, with the answers given.

### What is the difference between chunking and splitting? Can one chunk hold several split parts?

Splitting is the cut. Chunking is the whole strategy that turns the cuts into stored chunks. One
chunk often holds several segments, and one segment can end up in two chunks through overlap. See
[Terms](#terms).

### What are the dimensions?

The number of components in each embedding. Ours is 1,536: `EMBEDDING_DIMENSIONS` in
`packages/ai/src/services/embedding.service.ts` and the `vector(1536)` column on
`agent_context_document_chunks`. A model switch means a column change and a full re-embed, whatever
the size, because query and chunks must come from the same model.

| Model                          | Native dimensions  | Shorter sizes                          |
| ------------------------------ | ------------------ | -------------------------------------- |
| text-embedding-3-small (ours)  | 1536               | Any smaller size (`dimensions` option) |
| text-embedding-3-large         | 3072               | Any smaller size                       |
| gemini-embedding-001           | 3072               | Down to 128                            |
| voyage-context-3               | 1024               | 2048, 512, 256                         |
| Qwen3-Embedding 0.6B / 4B / 8B | 1024 / 2560 / 4096 | Any size from 32                       |

Shorter sizes work because these models use Matryoshka training: the first N components of a vector
already form a usable smaller embedding, with a small quality loss.

pgvector stores `vector` and `halfvec` columns up to 16,000 dimensions. Its HNSW and IVFFlat
indexes stop at 2,000 for `vector` and 4,000 for `halfvec`. We have no index today. A 3072 or 4096
model plus a later HNSW index would need `halfvec` or a shortened vector.

### Isn't "dimension" about matrices?

The word has two meanings:

| Sense                               | Example                                       | One embedding |
| ----------------------------------- | --------------------------------------------- | ------------- |
| Size of the vector space            | `EMBEDDING_DIMENSIONS = 1536`, `vector(1536)` | 1536          |
| Number of array axes (NumPy `ndim`) | Vector 1, matrix 2, tensor 3 or more          | 1             |

Embedding APIs, pgvector and our code always mean the first sense. An embedding is a point in a
space with 1,536 axes, the way a point on a map lives in 2.

Matrices appear around it:

- **Inside the model.** The layers are matrix multiplications. Their width (the hidden size) usually
  sets the embedding size, which is why each model has a fixed native size.
- **Per token, before pooling.** A 300-token chunk first becomes a 300 × 1,536 matrix, one row per
  token. Pooling (for example averaging the rows) collapses it to one vector. Late chunking cuts this
  matrix into chunk ranges before pooling.
- **Across chunks.** All chunk embeddings of an agent stacked together form an N × 1,536 matrix. A
  search compares the query vector with every row.

### Isn't the length of a vector the distance from its start to its end point?

Yes, in maths. "Length" was used in the programming sense (`array.length`). Precise wording:

- **Dimensions:** the number of components. Ours: 1,536.
- **Magnitude (norm):** the distance from the origin to the point. The vector (3, 4) has 2
  dimensions and magnitude 5.

The magnitude carries no meaning for retrieval:

- OpenAI returns embeddings normalised to magnitude 1, so every chunk sits on a unit sphere.
- Cosine similarity compares direction only. Our search uses `cosineDistance`, which is 1 minus
  the cosine.
- For vectors of magnitude 1, cosine similarity equals the dot product. Cosine, dot product and
  Euclidean distance then rank results the same way.

### How would a consultant explain this to a manager?

Agents answer from large document collections the way a colleague checks a library first.

1. **Index cards (chunking).** Documents are cut into cards of about half a page.
2. **Meaning fingerprints (embeddings).** Each card becomes 1,536 numbers. Cards about the same topic
   get similar fingerprints even when the wording differs ("holiday policy" finds "vacation
   entitlement").
3. **Look-up.** The question gets a fingerprint too. The 8 closest cards go to the AI, which writes
   the answer.

| Area                 | Status                                         | Verdict                     |
| -------------------- | ---------------------------------------------- | --------------------------- |
| Cutting documents    | Standard method, recommended size              | Best practice               |
| Storage and search   | Inside the existing database                   | Simple, cheap, reliable     |
| Fingerprint model    | OpenAI model from 2024                         | Works, no longer top        |
| Context on each card | Cards don't know which document they came from | Biggest missed quality gain |

The main weakness: a card saying "the notice period is 3 months" doesn't say whether it is the
employment contract, the office lease or a supplier agreement. The search can fetch the wrong card,
and the AI answers confidently from it. Advice: start with the cheap steps that add no services and
no running costs, then decide on the rest after seeing answer quality. (The ranked list above was
revised after this answer, see the next question.) Caveats:
benchmarks are a guide, not a promise, and a model switch is a planned one-off re-processing run.
None of this is a customer-facing problem today.

### Where does the document name come from?

From `agent_context_documents.name`, a required column. The worker already loads the document row
before chunking (`apps/worker/src/processors/agent-context-document.processor.ts`), so no extra
query is needed. On upload the name is the original filename (`file.name` in
`apps/api/src/services/agent-context-document.service.ts`). Users can rename it later
(`renameAgentContextDocument`, up to 255 characters).

That makes the name a weak source of chunk context:

1. **Filenames are often meaningless.** "Mietvertrag Büro Berlin 2025.pdf" helps the search.
   "scan_0042.pdf" or "Final_v3 (1).docx" adds nothing, or adds noise.
2. **A rename would leave the vectors stale.** Renaming does not re-run the extraction job, so the
   chunks would keep the old name in their embedding until a re-embed.
3. **The agent already sees the name.** `searchAgentContextDocumentChunks` joins the document and
   returns `documentName` with every result. Once a chunk is retrieved, the AI knows its source.
   Embedding the name only helps ranking, for questions that name a document ("what is the notice
   period in the office lease?").

Better sources of chunk context:

| Source                                                | Quality                                     | Effort                                                |
| ----------------------------------------------------- | ------------------------------------------- | ----------------------------------------------------- |
| Filename                                              | Random: good or useless                     | Trivial, plus a re-embed on rename                    |
| Title from file metadata (PDF title, DOCX properties) | Often empty or "Microsoft Word - Document1" | Small, depends on what `extractText` returns          |
| Heading path of the chunk ("Lease > §4 Termination")  | Very good for structured documents          | Medium: keep headings for md and docx, PDFs lose them |
| One LLM-written context line per chunk                | Good for every document, whatever its name  | Medium, plus a small cost per upload                  |

Revised recommendation: drop "embed the filename". Hybrid search goes first, because it does not
depend on names and fixes exact terms (codes, numbers, names). For chunk context, choose between the
heading path (no running cost, weak on PDFs) and Contextual Retrieval (works on every document, one
cheap model call per chunk at upload).

### Why is overlap important?

A cut can land in the middle of a thought. Overlap repeats the end of one chunk at the start of the
next, so a thought on a boundary is whole in at least one chunk.

> _...The supplier must deliver within 14 days._ ✂️ _If they fail to do so, the customer may cancel
> without penalty._

Without overlap, the second chunk reads "If they fail to do so, the customer may cancel". The
question "can we cancel if the supplier delivers late?" matches it weakly, and the AI doesn't see
the 14-day rule. With overlap, both sentences sit in one chunk.

| Benefit                                          | Cost                                                |
| ------------------------------------------------ | --------------------------------------------------- |
| A thought on a boundary stays whole in one chunk | Some text is stored and embedded twice              |
| Chunks start with their lead-in and match better | The same passage can fill two of the top 8 results  |
| Cheap: no extra model calls                      | Too much overlap blurs neighbouring chunks together |

Guideline: 10 to 20% of the chunk size. Ours is about 13%. Overlap only bridges neighbouring chunks.
It can't tell a chunk which document it belongs to, which is the bigger gap. Our overlap is a raw
200-character slice (see the chunker details above).

**Update 2026-12-04:** the ragna engine dropped overlap. Measured on the retrieval eval, 240
characters of overlap on top of `chunkdown`'s chunks made results worse, while one passage per
heading section fixed the loss. Details and numbers:
[chunker-library-choice-2026-12-04.md](./chunker-library-choice-2026-12-04.md#overlap).

### How many candidates should hybrid search fuse? Isn't top 50 a lot?

The 50 is not what the agent gets. Vector search and full-text search each propose their best
candidates, reciprocal rank fusion merges the two lists, and only the top 8 reach the agent.

Depth matters for fusion. A chunk that ranks 35th by meaning but 2nd by exact term should still win.
With 20 candidates per list it never enters the fusion. That is the exact-term case (codes, names)
hybrid search exists for.

| Source                         | Candidates per search before fusion                                                                      | Final results     |
| ------------------------------ | -------------------------------------------------------------------------------------------------------- | ----------------- |
| Azure AI Search hybrid         | Text up to 1,000 (`maxTextRecallSize`). Vector `k`, set to 50 when the reranker is on                    | top 50 by default |
| Elasticsearch RRF              | Default 10 (`rank_window_size`). Elastic's hybrid examples use 50; guidance: at least 2× the final count | `size`            |
| Anthropic Contextual Retrieval | 150 before reranking                                                                                     | top 20            |

- A reranker needs depth too: Azure's semantic ranker takes 50, Anthropic reranked 150.
- For us, depth costs almost nothing: the exact scan scores every chunk anyway.
- Decision for the design: 50 per list, top 8 to the agent, both constants tuned with the eval set.
  An earlier draft lowered it to 20; that was a reaction, not best practice.
- 8 is below Anthropic's 20 because `readKnowledge` lets the agent pull more context around a hit.

### What should the ragna engine's files be called?

`ragna.engine.ts` raises "what engine?". Options weighed: spell it out
(`ragna-knowledge-engine.ts`), rename the id to `builtin`, or name it after its store (`postgres`,
which undersells chunking and embedding). Chosen: the id stays `ragna`, every adapter's main file is
`<id>-knowledge-engine.ts` and exports `create<Id>KnowledgeEngine`. One `engine/` folder holds the
port, the registry and one subfolder per adapter.

## Sources

- [LangChain text splitter source](https://github.com/langchain-ai/langchain/blob/master/libs/text-splitters/langchain_text_splitters/base.py)
  and [recursive splitter docs](https://docs.langchain.com/oss/python/integrations/splitters/recursive_text_splitter)
- [LlamaIndex node parser modules](https://developers.llamaindex.ai/python/framework/module_guides/loading/node_parsers/modules/)
- [Contextual Retrieval (Anthropic)](https://www.anthropic.com/news/contextual-retrieval)
- [Late Chunking, arXiv 2409.04701](https://arxiv.org/abs/2409.04701) and
  [Jina write-up](https://jina.ai/news/late-chunking-in-long-context-embedding-models/)
- [Late chunking vs Contextual Retrieval (KX)](https://medium.com/kx-systems/late-chunking-vs-contextual-retrieval-the-math-behind-rags-context-problem-d5a26b9bbd38)
- [Context is Gold, arXiv 2505.24782](https://arxiv.org/abs/2505.24782)
- [voyage-context-3](https://blog.voyageai.com/2025/07/23/voyage-context-3/)
- [RAG chunking 2026 benchmark guide (PremAI)](https://www.premai.io/blog/rag-chunking-strategies-the-2026-benchmark-guide/)
  and [Fixed vs recursive vs semantic (Folarin)](https://folarin.dev/blog/chunking-strategies-for-rag)
- [pgvector README](https://github.com/pgvector/pgvector): column and index dimension limits
- [Qwen3 Embedding](https://qwenlm.github.io/blog/qwen3-embedding/) and
  [arXiv 2506.05176](https://arxiv.org/abs/2506.05176): sizes and custom dimensions
- [Gemini Embedding, arXiv 2503.07891](https://arxiv.org/abs/2503.07891) and
  [embedding models comparison (SurrealDB)](https://surrealdb.com/blog/embedding-models-comparison)
- [MTEB leaderboard, November 2026 (modelmenu)](https://modelmenu.dev/benchmarks/mteb) and
  [best embedding models, November 2026 (Aight)](https://getaight.ai/blog/best-embedding-models/)
- [Azure: hybrid search scoring (RRF)](https://learn.microsoft.com/en-us/azure/search/hybrid-search-ranking),
  [hybrid query](https://learn.microsoft.com/en-us/azure/search/hybrid-search-how-to-query) and
  [vector query](https://learn.microsoft.com/en-us/azure/search/vector-search-how-to-query)
- [Elastic: retriever reference](https://www.elastic.co/guide/en/elasticsearch/reference/8.19/retriever.html),
  [linear retriever](https://www.elastic.co/docs/reference/elasticsearch/rest-apis/retrievers/linear-retriever)
  and [hybrid search example](https://search-labs.elastic.co/search-labs/blog/articles/going-gopher-hunting-hybrid)
- [Hybrid search in Elasticsearch with RRF (DEV)](https://dev.to/akshay_gupta/hybrid-search-in-elasticsearch-combining-bm25-and-knn-with-rrf-2k3e)
  and [fusion methods compared (BigDataBoutique)](https://bigdataboutique.com/blog/hybrid-search-fusion-methods-compared)
