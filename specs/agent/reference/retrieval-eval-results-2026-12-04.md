---
type: reference
---

# Retrieval eval: results (2026-12-04)

Results of the retrieval eval for #517: the `legacy` engine (the agent-context pipeline before #517)
against the `ragna` engine (chunkdown chunks with heading paths, hybrid vector and full-text
search). How the eval works: [517 design.md](../517-knowledge-bases/design.md#retrieval-eval) and
[retrieval-eval-research-2026-12-04.md](./retrieval-eval-research-2026-12-04.md). Reports:
`apps/worker/test/knowledge/eval/baseline.json` (legacy) and `ragna.json`.

## Setup

- Corpus: 26 documents, about 400k characters: English pages from our docs, German federal laws.
- Both engines use `text-embedding-3-small` (1536 dimensions) through the on-disk embedding cache,
  so a re-run with the same inputs gives the same numbers.
- `hit@8`: one of the 8 returned passages contains an expected answer span. `mrr@8`: 1 divided by
  the rank of the first hit. Paired test: exact two-sided McNemar on `hit@8`.
- Success signal in the PRD: `hit@8` "rises significantly (paired test) over the baseline, overall
  and for exact-term questions".

## Round 1: 60 questions

| Engine | hit@8 | mrr@8 | Characters per question |
| ------ | ----- | ----- | ----------------------- |
| legacy | 0.867 | 0.597 | 11,632                  |
| ragna  | 0.950 | 0.752 | 6,621                   |

Ragna fixed 7 (q02, q15, q17, q28, q37, q49, q50) and broke 2 (q04, q51). McNemar p = 0.18.

## Round 2: 100 questions

40 more questions (q61 to q100), drafted by a model and balanced to 25 per language pair. Sven
rewrote the 8 paraphrase drafts in his own words without reading the passages.

| Engine | hit@8 | mrr@8 | Characters per question |
| ------ | ----- | ----- | ----------------------- |
| legacy | 0.860 | 0.603 | 11,514                  |
| ragna  | 0.920 | 0.747 | 6,669                   |

| Group          | n   | legacy hit@8 | ragna hit@8 | legacy mrr@8 | ragna mrr@8 |
| -------------- | --- | ------------ | ----------- | ------------ | ----------- |
| cross-language | 50  | 0.820        | 0.900       | 0.520        | 0.692       |
| exact-term     | 16  | 0.938        | 1.000       | 0.677        | 0.946       |
| paraphrase     | 22  | 0.818        | 0.864       | 0.575        | 0.632       |
| section        | 12  | 1.000        | 1.000       | 0.903        | 0.917       |
| de→de          | 25  | 0.840        | 0.920       | 0.642        | 0.774       |
| de→en          | 25  | 0.720        | 0.840       | 0.525        | 0.696       |
| en→de          | 25  | 0.920        | 0.960       | 0.516        | 0.689       |
| en→en          | 25  | 0.960        | 0.960       | 0.730        | 0.828       |

Ragna fixed 10 (round 1's seven plus q77, q87, q90) and broke 4 (q04, q51, q81, q92). McNemar p
= 0.18. Both engines miss q44, q73, q84 and q85.

## Round 3: four questions rewritten

After round 2, Sven rewrote the four questions ragna broke, in his own words:

| id  | Round 2                                        | Round 3                                | legacy | ragna |
| --- | ---------------------------------------------- | -------------------------------------- | ------ | ----- |
| q04 | oversized attachments visible to agent         | attachments visible to an agent        | miss   | miss  |
| q51 | Arbeitsverbot vor Geburtstermin Beginn         | Arbeitsverbot vor Geburtstermin        | hit    | hit   |
| q81 | in welchem Format werden Dokumente gespeichert | Wie werden Dokumente gespeichert?      | hit    | miss  |
| q92 | fine for missing written contract terms        | fee for missing written contract terms | hit    | hit   |

| Engine | hit@8 | mrr@8 | Characters per question |
| ------ | ----- | ----- | ----------------------- |
| legacy | 0.850 | 0.610 | 11,506                  |
| ragna  | 0.940 | 0.751 | 6,691                   |

Ragna fixed 10 and broke 1 (q81). McNemar p = 0.012.

**This p-value is biased toward ragna and doesn't count as meeting the success signal.** Only the
questions ragna had lost were rewritten, so the change could only remove ragna's losses. Round 2
is the fair comparison. What round 3 does show: ragna's losses were sensitive to wording. Two
became hits for both engines, and one a miss for both.

## Round 4: 120 questions (2026-12-12)

One document and 20 questions added (q101 to q120): the European Commission's guidelines on the
Article 50 AI Act transparency obligations, English, 172k characters. It is converted from PDF
with RAGNA's own extraction and left unedited, so page headers, footnotes and broken lines stay in,
as in a real upload. The first 100 questions are the round 3 versions.

| Engine | hit@8 | mrr@8 | Characters per question |
| ------ | ----- | ----- | ----------------------- |
| legacy | 0.833 | 0.598 | 11,496                  |
| ragna  | 0.917 | 0.732 | 7,168                   |

| Questions          | n   | legacy hit@8 | ragna hit@8 | legacy mrr@8 | ragna mrr@8 |
| ------------------ | --- | ------------ | ----------- | ------------ | ----------- |
| q01 to q100        | 100 | 0.840        | 0.940       | 0.607        | 0.751       |
| q101 to q120 (PDF) | 20  | 0.800        | 0.800       | 0.551        | 0.638       |

Ragna fixed 14 and broke 4 (q81, q101, q111, q114). McNemar p = 0.031.

- **This p-value carries round 3's bias.** The first 100 questions include the four rewrites made
  only for ragna's losses. The fair new evidence is q101 to q120.
- **On the PDF text the engines draw on hits.** Both find 16 of 20. Ragna fixed 3 (q103, q105,
  q120) and broke 3 (q101, q111, q114). It still ranks better (`mrr@8` +0.09) and returns fewer
  characters. A likely reason: chunking along Markdown structure helps less when the structure is PDF noise.
- **A new document is also a new distractor.** Legacy now misses q10, which it hit in round 3: two
  Article 50 passages took its slots. Ragna's results on q01 to q100 are unchanged.

## What it means

- **The success signal is not met as written.** The `hit@8` gain is not significant at 0.05, and
  exact-term rises by a single question out of 16.
- **Why `hit@8` can't show it.** Legacy already finds 86% of the answers, so at most 14 questions
  can improve. With 10 fixed against 4 broken, the test needs far more questions to reach
  significance. 40 more questions left p unchanged.
- **Where ragna is better.** Ranking: `mrr@8` rises by 0.14, so the right passage sits higher.
  Cost: 42% fewer characters reach the model. No kind and no language pair gets worse on `hit@8`.
  The largest gains are de→en (+0.12) and cross-language (+0.08), the cases the heading path in
  every passage was built for.
- **What the eval doesn't measure.** Whether the agent answers correctly from the passages. That
  belongs to the tool-use eval in #310.

## Lessons for later evals

- Pick the success metric with the baseline in view. Near a ceiling, `hit@k` barely moves; a
  ranking metric (`mrr`, `ndcg`) with a paired test on it shows more.
- State the test for every metric that counts before the run. Adding one after seeing the result
  has to be reported as added afterwards.
- A question changed after a run only for the questions one engine missed favours that engine.
  Such rewrites are recorded per question, and both engines run again on the changed set.
