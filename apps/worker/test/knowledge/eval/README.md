# Retrieval eval

The eval measures one thing: when an agent searches a knowledge base, does the engine return a
passage that contains the answer? No model answers and nothing is judged. A question counts as a
hit when one of the returned passages contains one of its answer spans verbatim (whitespace ignored).

Why it is built this way: [517 design.md, "Retrieval eval"](../../../../../specs/agent/517-knowledge-bases/design.md#retrieval-eval).
Why these metrics and this many questions: [retrieval-eval-research-2026-12-04.md](../../../../../specs/agent/reference/retrieval-eval-research-2026-12-04.md).
How the `ragna` engine searches (chunks, embeddings, full text, rank fusion): [knowledge-search-explained.md](../../../../../specs/agent/reference/knowledge-search-explained.md).
Results so far: [retrieval-eval-results-2026-12-04.md](../../../../../specs/agent/reference/retrieval-eval-results-2026-12-04.md).

## How it works

```
  corpus/*.md + manifest.json        questions.json
            │                               │
            └──────────────┬────────────────┘
                           ▼
                 loadEvalInputs (corpus.ts)
                 ├─ manifest and corpus/ list the same files
                 ├─ every answer span occurs exactly once in the corpus
                 └─ inputsHash = sha256(corpus + manifest + questions)
                           │
                           ▼
      ┌──────────── engine (--engine legacy | ragna) ────────────┐
      │  1. ingest    every document through startIngest()       │
      │               (chunk and embed; embeddings are cached)   │
      │  2. retrieve  every question through retrieve(limit: 8)  │
      └──────────────────────────┬───────────────────────────────┘
                                 ▼
                 scoreQuestion (metrics.ts)
                 does a passage contain an answer span?
                                 │
                                 ▼
                 report: overall, per kind, per language pair
                                 │
                 ┌───────────────┴───────────────┐
                 ▼                               ▼
           --out report.json           --compare other.json
                                       fixed, broken, McNemar p
```

1. **Load.** `corpus.ts` reads the corpus, the manifest and the questions. It stops when a span
   is missing or occurs twice, because then a hit would mean nothing. Labels are text, never chunk
   ids, so they stay valid when the chunker changes.
2. **Ingest.** All documents go into one knowledge base through the `KnowledgeEngine` port, the
   same one production uses. `legacy` is the pre-#517 pipeline, in memory. `ragna` keeps its
   chunks in Postgres, so it runs against the test database.
3. **Retrieve.** Each question goes to `retrieve()` with `limit: 8`, the number of passages the
   agent gets. Only those 8 count.
4. **Score.** Per question: hit or not, the share of its spans found, the rank of the first hit
   and the characters returned.
5. **Report.** Averages overall, per question kind and per language pair, printed as a table.
   Every miss prints its top passages.

## Files

| File                                           | Role                                                         |
| ---------------------------------------------- | ------------------------------------------------------------ |
| `corpus/`                                      | The documents, with sources and licenses in its `README.md`  |
| `corpus/manifest.json`                         | One entry per document: file, language, source URL, license  |
| `questions.json`                               | The questions with their answer spans                        |
| `run.ts`                                       | The runner and the engine registry (`ENGINES`)               |
| `corpus.ts`, `spans.ts`                        | Loading, validation, span matching                           |
| `metrics.ts`, `compare.ts`, `format-report.ts` | Scoring, the paired test, the stdout table                   |
| `embedding-cache.ts`                           | On-disk embedding cache in `.cache/` (gitignored)            |
| `legacy-engine.ts`, `legacy-chunker.ts`        | The pre-#517 pipeline behind the port, for the baseline      |
| `test-database-scope.ts`                       | Workspace and knowledge base rows for engines that need them |
| `baseline.json`, `ragna.json`                  | Committed reports of `legacy` and `ragna`                    |

The `*.test.ts` files test the eval code itself and run with the normal worker suite.
`corpus.test.ts` also checks the committed corpus and questions, so a broken label fails CI.

## Run it

The eval calls the real embedding API, so `OPENAI_API_KEY` must be set in `.env`. A run costs cents,
and a re-run with unchanged inputs is free thanks to the cache. It is not part of CI.

```bash
# legacy engine, in memory
pnpm --filter @repo/worker eval:knowledge

# ragna engine: needs the test database (pnpm --filter @repo/worker test:setup, one time).
# NODE_ENV=test makes @repo/config load .env.testing, which points at studio_test.
# The run truncates that database, and refuses to run against any other.
NODE_ENV=test pnpm --filter @repo/worker eval:knowledge --engine ragna

# write a report, or compare with a committed one
NODE_ENV=test pnpm --filter @repo/worker eval:knowledge --engine ragna --out ragna.json --compare baseline.json
```

`--out` and `--compare` paths are relative to where you type the command. `--no-cache` skips the
embedding cache.

## Read the output

```
group                 n    hit@8  recall@8  mrr@8  chars/q
overall               120  0.xxx  0.xxx     0.xxx  nnnn
kind: cross-language  58   ...
pair: en→de           ...
```

| Column     | Meaning                                                                          |
| ---------- | -------------------------------------------------------------------------------- |
| `hit@8`    | Share of questions with an answer span in one of the 8 passages. The main number |
| `recall@8` | Share of all spans found. Differs from `hit@8` only for multi-span questions     |
| `mrr@8`    | Mean of 1 / rank of the first hit. 1.0 means the hit is always on top            |
| `chars/q`  | Characters returned per question. A cost guard: more text is not a free win      |

The question kinds are `paraphrase` (other words than the text), `exact-term` (an env var, a
product code), `section` (a clause number, may need several spans) and `cross-language` (asked in
one language, answered in the other). The language pair reads question language → document
language.

**A miss** lists its top passages. Read them before blaming the engine. If a passage answers the
question with other words, the label is too narrow: add that passage's sentence as a second span.

**A comparison** lists the questions that were `fixed` (missed before, hit now) and `broken`
(the reverse), with an exact McNemar p-value. Only flipped questions count, so with a few flips a
difference can easily be chance. A change ships when it shows no significant drop, and every drop
in a kind or language pair is explained.

## Change the inputs

**Add a question.** Append it to `questions.json`:

```json
{
  "id": "q121",
  "kind": "paraphrase",
  "language": "en",
  "question": "login allowlist left blank",
  "answers": ["An empty value allows every user."]
}
```

- `answers` are short verbatim spans, one sentence at most, each found exactly once in the
  corpus. Whitespace doesn't matter. If a span occurs twice, make it longer.
- Write the question like an agent's search query: a few words, not a full sentence.
- A model may draft questions. A person rewrites every `paraphrase` question without looking at
  the passage, or it copies the passage's words and flatters the engine.
- Update `EXPECTED_QUESTION_COUNT` in `corpus.ts` and the count in `corpus.test.ts`.

**Add a document.** Put the Markdown file in `corpus/`, add its manifest entry and its row in
`corpus/README.md`. Only add texts we may redistribute. A document converted from another format
is committed unedited and listed under `ignorePatterns` in the root `.oxfmtrc.json`, so the formatter never changes the text the
spans point at.

**Then regenerate the reports.** Any change to the corpus, manifest or questions changes
`inputsHash`, and reports with different hashes refuse to compare. Run both engines with `--out`
and commit the new `baseline.json` and `ragna.json` together with the input change.
