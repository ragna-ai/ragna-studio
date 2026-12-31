---
type: reference
---

# Retrieval eval: best practices (2026-12-04)

Research note for #522, input to the "Retrieval eval" section of
[517 design.md](../517-knowledge-bases/design.md#retrieval-eval). It answers the seven questions in
the issue. Decided with Sven on 2026-12-04: 50 questions growing toward 100, LLM drafts with a
human rewrite, German corpus from federal laws, answer checks in #310. The design doc holds the
result.
Related notes: [rag-chunking-research-2026-12-03.md](./rag-chunking-research-2026-12-03.md),
[knowledge-providers-research-2026-12-03.md](./knowledge-providers-research-2026-12-03.md).

## Terms

| Term        | Meaning                                                                                    |
| ----------- | ------------------------------------------------------------------------------------------ |
| hit at k    | 1 if any of the top k passages holds the answer, else 0. Averaged: hit rate at k.          |
| recall at k | Share of a question's required answers found in the top k. Equals hit at k for one answer. |
| MRR         | Mean of 1 / rank of the first hit (0 if none). Rewards putting the hit on top.             |
| nDCG        | Position-discounted gain over graded relevance labels (0, 1, 2, ...).                      |
| qrels       | TREC/BEIR name for relevance labels: query id, document id, grade.                         |
| discordant  | A question that one run hits and the other misses. Only these decide a comparison.         |

## 1. Metrics

- Sources agree: recall at the k the model actually sees is the main gate. Scoring k = 20 when the
  agent gets 8 passages looks good and says nothing.
- Add one ranking metric. MRR fits when one passage usually answers. nDCG needs graded labels,
  which a small hand-made set doesn't have; with binary labels it adds little over MRR.
- Precision at k is weak for us. The agent reads around a hit with `readKnowledge`, and the merge
  step changes passage sizes. Chroma's chunking study scores token-level precision and IoU instead,
  because chunk counts aren't comparable across chunkers.
- **For us:** hit rate at 8 stays primary. Questions that need two places (`section` kind) list
  several spans and report recall at 8. MRR stays. Add returned characters per question as a cost
  guard, so a change can't buy recall by returning three times the text. Skip nDCG and precision.

## 2. Question set

- **Hand-written vs generated.** Practitioner guides and papers recommend real or hand-written
  questions, weighted toward known failures. LLM-generated questions are longer than real ones
  (one 2026 study: 15.7 vs 6.8 words), less diverse, and tend to copy the passage's wording.
- **Same-family bias.** Mixed evidence. It matters for absolute scores and for comparing answer
  models; rankings of retriever configurations held up in "Can we evaluate RAGs with synthetic
  data?". Our retrieval eval has no answering model, so the real risk is word overlap, which
  flatters exact-term matching and hides paraphrase failures.
- **For us:** LLM drafts are fine as a starting point. A person rewrites every `paraphrase`
  question without looking at the passage, and keeps questions short.
- **Who writes the query.** In production the agent's model writes the `searchKnowledge` query,
  not the user. Questions should look like such queries.

## 3. How many questions

Small sets are noisy. For a hit rate near 80%:

| Questions | 95% interval of one run's hit rate |
| --------- | ---------------------------------- |
| 50        | about ±11 points                   |
| 100       | about ±8 points                    |

Comparing two runs on the same questions is far stronger than comparing two intervals. A paired
test looks only at discordant questions. With an exact McNemar (sign) test, 6 questions fixed and
none broken gives p = 0.03; 8 fixed and 1 broken gives p = 0.04. IR studies (Urbano et al. 2019,
Smucker et al. 2007) recommend the paired t-test or a permutation test for small topic sets and
warn that the bootstrap gives too-small p-values below about 50 topics. 25 to 50 topics is the
usual floor to tell retrieval methods apart.

- **For us:** start with 50, grow toward 100 with real misses. The report lists every flipped
  question and the paired p-value. If we ever tune weights or thresholds on the set, keep a
  holdout part we don't tune on (a 2026 paper picked its best of 126 configs on the same 100
  questions it reported on).

## 4. Labelling

| Option                | Chunker change | Cost            | Notes                                       |
| --------------------- | -------------- | --------------- | ------------------------------------------- |
| Answer text span      | survives       | free per run    | our plan; Chroma scores tokens the same way |
| Passage or chunk id   | breaks         | free per run    | Ragas `IDBasedContextRecall`, BEIR qrels    |
| Document id           | survives       | free per run    | too coarse: a long document always "hits"   |
| LLM judge per passage | survives       | model call each | UMBRELA: fair label agreement, good ranking |

- LLM judges (UMBRELA, TREC RAG 2024) agree only fairly with humans per label (Cohen's κ) but rank
  systems well (Kendall's τ 0.8 to 0.9). At the top of a leaderboard the agreement drops, and a
  system can be tuned toward the judge.
- Hand labels miss relevant passages: CanLegalRAGBench added expert-confirmed documents to its gold
  set after the fact.
- **For us:** keep spans. The runner fails on load when a span isn't found exactly once in the
  corpus. Spans stay short (one sentence) so a chunk boundary rarely cuts one. Each miss prints
  the top passages, so a person can add a second valid span instead of blaming the retriever.
  An LLM judge only later, for real user queries without labels.

## 5. Retrieval only or end to end

- Sources agree on scoring retrieval and answers separately, so a failure points at one stage.
- Agents often answer without reading what they found: in one study of 12,000 runs, 617 of 1,000
  multi-hop questions got zero read calls. An enterprise study found the same hit rate for agentic
  and plain RAG but less grounded answers from the agent.
- Agent runs vary between runs; multi-run evaluation is needed there. Retrieval varies far less,
  but hosted embeddings are not bit-stable: our first baseline moved `mrr@8` by 0.003 between two
  runs with nothing changed. Caching embeddings makes a retrieval re-run identical.
- **For us:** phase 1 is retrieval only. Answer checks (searched before answering, read around
  the hit, cited source holds the span) belong in the tool-use eval #310, or in phase 2 #518 for
  answer-only mode. Citation correctness can reuse the span labels, no judge needed.

## 6. Tools

| Package          | License    | Runtime | Fit                                                                                   | Verdict             |
| ---------------- | ---------- | ------- | ------------------------------------------------------------------------------------- | ------------------- |
| Ragas            | Apache-2.0 | Python  | canonical RAG metrics; ID and non-LLM recall need no judge                            | borrow names        |
| DeepEval         | Apache-2.0 | Python  | pytest-style; RAG and agent metrics; hosted upsell (Confident AI)                     | no                  |
| promptfoo        | MIT        | Node    | prompt comparison, red-teaming; RAG metrics LLM-graded; OpenAI-owned since March 2026 | no                  |
| BEIR/MTEB format | n/a        | n/a     | corpus.jsonl, queries.jsonl, qrels by document id                                     | no: id-based labels |

The metrics are a few dozen lines. A Python sidecar doesn't fit a Bun stack, and promptfoo is a
framework for a much bigger problem. **For us:** keep our small runner, use the standard metric
names (`hit@8`, `recall@8`, `mrr@8`) so numbers read like Ragas and BEIR results.

## 7. Multilingual

- Cross-language retrieval is the weak spot: ChemCLIR-Bench (2026) measured embeddinggemma at
  0.69 for English queries on English documents and 0.18 on German documents. A lexical (BM25)
  leg can't help when query and passage share no words.
- MIRACL is monolingual per language; MKQA queries a fixed English corpus. Neither tests German
  and English mixed in one knowledge base.
- **Fair corpus:** distinct documents per language, not translations of each other (a translated
  copy would turn every cross-language question into a same-language one). Balance questions over
  the four cells: DE to DE, EN to EN, DE to EN, EN to DE. `apps/docs` is English only. German
  federal laws are official works without copyright (§ 5 UrhG) and bring clause numbers.
- **For us:** questions carry `language`, documents carry it in the corpus manifest, the report
  breaks results down by kind and by language pair.

## 8. Operating it

- **Baseline:** the committed report holds per-question results, the embedding model id and a
  hash of corpus and questions. A comparison is only valid when the hashes match.
- **Compare, don't threshold:** not in CI, so no hard gate. A pipeline change ships when the paired
  test shows no significant drop overall and the per-kind or per-language drops are explained.
- **Cost:** ingesting 5 to 10 documents and embedding 50 to 100 queries costs cents per run.
- **#310:** separate suites with the same conventions (explicit script, real model key, JSON report).
  The knowledge cases of the tool-use eval reuse this corpus and its span labels.

## Sources

- [RAG retrieval metrics, golden sets (ankurm.com)](https://ankurm.com/rag-retrieval-evaluation-java-recall-mrr-ndcg-golden-dataset/),
  [dataaihub](https://www.dataaihub.co/learn/retrieval-evaluation),
  [exploreagentic](https://exploreagentic.ai/insights/enterprise-rag-evaluation/)
- [Agentic RAG golden set (DEV)](https://dev.to/shubhampalriwala/how-to-evaluate-agentic-rag-metrics-benchmarks-and-a-golden-set-from-production-283g)
  and [question sets that mislead (DEV)](https://dev.to/hussnainoffical/how-to-evaluate-rag-retrieval-in-2026-question-sets-metrics-that-mislead-and-a-practical-recipe-2nh8)
- [Academic advisor retrieval study, arXiv 2609.03901](https://arxiv.org/pdf/2609.03901) (small set, bootstrap, tuning on test)
- [Urbano et al., significance tests in IR, arXiv 1905.11096](https://arxiv.org/pdf/1905.11096)
  and [Smucker et al., agreement among tests](https://maroo.cs.umass.edu/getpdf.php?id=885)
- [Statistical significance in retrieval evals (ZeroEntropy)](https://zeroentropy.dev/concepts/statistical-significance/)
- [Can we evaluate RAGs with synthetic data?](https://www.researchgate.net/publication/394540510_Can_we_Evaluate_RAGs_with_Synthetic_Data),
  [DataMorgana, arXiv 2501.12789](https://arxiv.org/html/2501.12789v1),
  [RAGalyst, arXiv 2511.04502](https://arxiv.org/pdf/2511.04502),
  [synthetic test collections (Rahmani)](https://rahmanidashti.github.io/blog/2024/paper-synthetic-test/)
- [Chroma: evaluating chunking strategies](https://www.trychroma.com/research/evaluating-chunking)
- [Ragas context recall](https://docs.ragas.io/en/stable/concepts/metrics/available_metrics/context_recall/)
  and [ID-based metrics tutorial](https://www.krishnaik.in/ai-tutorials/ragas/id-based-context-metrics)
- [UMBRELA, arXiv 2406.06519](https://arxiv.org/html/2406.06519),
  [benchmarking LLM judges, arXiv 2504.12558](https://arxiv.org/html/2504.12558),
  [LLM assessment can't replace humans, arXiv 2412.17156](https://arxiv.org/html/2412.17156)
- [CanLegalRAGBench, arXiv 2605.30497](https://arxiv.org/pdf/2605.30497) (gold set gaps)
- [Agentic RAG multi-run evaluation, arXiv 2611.31266](https://arxiv.org/pdf/2611.31266),
  [agentic retrieval (Wire)](https://usewire.io/glossary/agentic-retrieval/),
  [MM-R2, arXiv 2607.22643](https://arxiv.org/pdf/2607.22643)
- [promptfoo vs DeepEval vs Ragas (qaskills)](https://qaskills.sh/blog/promptfoo-vs-deepeval-vs-ragas-2026),
  [promptfoo after the OpenAI acquisition (genai.qa)](https://genai.qa/blog/promptfoo-alternatives/)
- [ChemCLIR-Bench, arXiv 2609.23231](https://arxiv.org/html/2609.23231v1),
  [MMTEB (ICLR 2025)](https://proceedings.iclr.cc/paper_files/paper/2025/file/fc0e3f908a2116ba529ad0a1530a3675-Paper-Conference.pdf),
  [M3-Embedding, arXiv 2402.03216](https://arxiv.org/pdf/2402.03216)
