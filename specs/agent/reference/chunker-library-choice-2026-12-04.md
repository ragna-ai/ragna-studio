---
type: reference
---

# Chunker: why we use chunkdown (2026-12-04)

Reference note for #517. It records why the ragna engine splits Markdown with the `chunkdown`
package instead of our own code, which packages lost and why, and what to watch. Terms (split,
segment, chunk, chunking) follow
[rag-chunking-research-2026-12-03.md](./rag-chunking-research-2026-12-03.md).

## Why we looked again

The first ragna chunker (S3, `CHUNKER_VERSION` 1) was hand-written. It found headings with a
regular expression: `^(#{1,6})\s+(.+?)\s*#*\s*$`. Code scanning flagged it as a polynomial regular
expression (CodeQL `js/polynomial-redos`). A heading line of `#` followed by about 100,000 spaces
kept it busy for more than five minutes. Any uploaded file reaches the chunker, so one file could
block a worker. The code never shipped in a release.

The regex was a symptom. Parsing Markdown by hand also missed CommonMark cases: setext headings
(`Title` underlined with `===`), closing hash sequences, `#` inside heading text (`C#`). So the
question became: should a library do the parsing, or the whole chunking?

## A chunker does two jobs

1. **Parse the structure:** headings, paragraphs, lists, tables, code fences. This is where
   hand-written code went wrong. A tested parser should do it.
2. **Pack into passages:** a target size, the heading path per passage, maybe overlap. These are
   our product rules, tuned with the retrieval eval.

## Splitting methods compared

| Method                                  | Works on       | How it cuts                                                                                                                                                                                                                                                      |
| --------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Recursive character (LangChain)         | flat string    | Tries separators in order (blank line, line break, space, character), then merges pieces up to the size. LangChain JS's `MarkdownTextSplitter` is this with heading markers `##` to `######` first; it records no heading per chunk and ignores setext headings. |
| `SentenceSplitter` (LlamaIndex default) | flat string    | Paragraphs (three line breaks), then sentences (nltk), then clauses (a comma/period/semicolon regex), then spaces; then merges. Default 1,024 tokens with 200 overlap. It is the default `Settings.node_parser`.                                                 |
| `MarkdownNodeParser` (LlamaIndex)       | headings       | Starts a node at every heading (not inside code fences) and stores the ancestor headings as `header_path`; the node's own heading is not in it. No size limit, so long sections stay one node. Usually chained with `SentenceSplitter`.                          |
| Our S3 chunker (version 1)              | regex + string | Heading split by regex, then the recursive pattern inside each section, 15% overlap.                                                                                                                                                                             |
| `chunkdown` (version 2)                 | syntax tree    | Top-down: a section that fits stays whole; a section too big is split into its children; only a single oversized node is split inside, at scored boundaries.                                                                                                     |

How `chunkdown` works in more detail:

- It parses Markdown with micromark/mdast into a syntax tree and reshapes it so each heading owns
  its section (paragraphs, lists, tables, code, sub-sections).
- `chunkSize` counts the visible text, not the raw Markdown. Links and formatting don't inflate a
  chunk.
- `maxOverflowRatio` lets a chunk grow past `chunkSize` (1.5 = up to 50% larger) so a whole unit
  (section, list item, paragraph) is not cut. **This is not overlap.**
- Inside an oversized node, each boundary gets a weight (a sentence end beats a comma, a comma
  beats a word gap) minus penalties for protected spans (links, images, inline code, formatting).
  Words are never split.
- `maxRawSize` caps the raw Markdown length of a chunk, for embedding model limits.
- Tables that must be split repeat their header row in every part.
- Each chunk has `breadcrumbs`: the ancestor headings (field `text`, plus `depth`). A heading
  inside the chunk itself is **not** in the breadcrumbs.
- Small neighbouring sections are packed into one chunk. Our adapter splits such a chunk at its
  inner headings again (see "Eval gate"), so the heading path is breadcrumbs plus the section's
  own heading chain.
- There is **no overlap option** (checked in the 3.6.2 types: `chunkSize`, `maxOverflowRatio`,
  `maxRawSize`, `rules`).

The input that hung our regex took 25 ms in `chunkdown`.

## Candidates

Checked on npm and GitHub on 2026-12-04 with the dependency-choice skill.

| Package                    | License | Last release | Downloads/week | Dependencies                                                          | Verdict                                                                                                                          |
| -------------------------- | ------- | ------------ | -------------- | --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `chunkdown` 3.6.2          | MIT     | 2026-11      | 12k            | 58 packages installed (MIT, one ISC), 4.8 MB, micromark/mdast family  | **Chosen.** Structure-aware, breadcrumbs, safe on hostile input. Risks below.                                                    |
| `@langchain/textsplitters` | MIT     | 2026-09      | 2.2M           | `js-tiktoken`, peer `@langchain/core` (7 more, including `langsmith`) | Rejected. A framework for one function, and no JS splitter keeps the heading path. LangChain was already rejected in the design. |
| `@chonkiejs/core`          | MIT     | 2026-10      | 26k            | 1                                                                     | Rejected. Version 0.0.x, "still under active development", no chunker knows headings.                                            |
| `marked` (lexer only)      | MIT     | 2026-11      | 138M           | 0, already used by `@repo/export` and `@repo/mail`                    | Fallback. Parses safely; we would keep our own packing code (option A below).                                                    |

Options we weighed:

- **A:** `marked.lexer()` for parsing, our own packing and overlap. No new package in the workspace.
- **B:** `chunkdown` for the whole job, without overlap. Least code of our own. **Chosen by Sven.**
- **C:** keep the hand-written chunker, fix the regex to run in linear time. Leaves the other
  CommonMark gaps.

## Overlap

`chunkdown` writes no overlap. We accept that because:

- `maxOverflowRatio` keeps whole units together, so fewer passages are cut mid-thought.
- Overlap has mixed evidence: Chroma's chunking study scored lower overlap better.
- The agent can read around a hit with `readKnowledge`.
- The core merges adjacent passages of a hit into one text and removes repeated text generically
  (the longest end of one passage that starts the next, whitespace-normalised, at least 20
  characters). It does not depend on any chunker's overlap format. For ragna it finds nothing to
  remove, since ragna writes no overlap; it exists for vendor engines (Azure, Bedrock) that write
  their own overlap, and for a later overlap change, without a core change.

We measured overlap on top of `chunkdown`'s chunks: 240 characters (about 15%) from a sentence
boundary, within the same heading path. It made results worse (hit@8 0.883 against 0.900 without),
fixing two English questions but breaking one more German-to-English one (see "Eval gate"). The
heading path per section mattered, not overlap.

## Risks and how we contain them

- **One maintainer.** `chunkdown` is imported in one file only:
  `packages/knowledge/src/engine/ragna/chunker.ts`. `chunkMarkdown()` and `TextChunk` are our
  contract. Replacing the package touches that file; option A is the ready fallback.
- **Behaviour changes on upgrade.** Chunk boundaries are part of the index. Any upgrade that changes
  output needs a `CHUNKER_VERSION` bump, which re-indexes through the normal index switch, and an
  eval run.
- **Size unit.** `chunkSize` counts visible text, so raw chunks are larger than the number says.
  `maxRawSize` keeps them under the embedding batch limits.

## Markdown libraries in the repo

`chunkdown` brings micromark/mdast through its regular dependencies (it has no peer dependencies).
We checked whether the repo should move all Markdown parsing to micromark. Decided with Sven: no,
keep the libraries as they are.

| Library            | Used by                                                                       | Job                                |
| ------------------ | ----------------------------------------------------------------------------- | ---------------------------------- |
| `marked` 18        | `@repo/export` (`lexer` tokens for DOCX/PDF), `@repo/mail` (Markdown to HTML) | parsing in our own code            |
| `marked` 17        | `@tiptap/markdown` in `@repo/editor`                                          | third-party dependency             |
| `marked` 16 and 18 | `mermaid` and `@markmend/*` under `vue-stream-markdown` (chat, docs)          | third-party dependency             |
| `mdream`           | `@repo/mail`, `apps/webbrowser`                                               | HTML to Markdown (other direction) |
| micromark/mdast    | `chunkdown` in `@repo/knowledge`                                              | Markdown to tree for chunking      |

Why not consolidate:

- `marked` stays installed anyway. Tiptap, mermaid and the chat renderer depend on it, in three
  versions. Porting `@repo/export` and `@repo/mail` would remove no package.
- The port is real work: mdast has a different shape than `marked` tokens, and both modules work
  and are tested.
- `mdream` converts the other way, so micromark can't replace it.
- Both parsers follow CommonMark and GFM closely; one parser everywhere would only fix edge cases.

Revisit when tiptap, mermaid and the chat renderer stop pulling `marked`, or when mail's Markdown to
HTML path changes for safety reasons (micromark escapes raw HTML by default).
The three `marked` versions come from third-party packages; merging them would need overrides that
risk breaking those packages.

## Eval gate

Adopted only if the retrieval eval does not get worse than the S3 chunker (`ragna.json`: hit@8
0.950, mrr@8 0.731 on 60 questions): overall within one flipped question, and no kind or language
pair lower. Result (2026-12-04), hit@8 / mrr@8 on 60 questions:

| Variant                                       | hit@8 | mrr@8 | de→en hit@8 | Verdict     |
| --------------------------------------------- | ----- | ----- | ----------- | ----------- |
| S3 chunker, version 1 (`ragna.json` before)   | 0.950 | 0.731 | 0.933       | reference   |
| `chunkdown` as is, no overlap                 | 0.900 | 0.668 | 0.667       | fails       |
| `chunkdown` + 240-char overlap                | 0.883 | 0.675 | 0.667       | fails       |
| `chunkdown` + one passage per heading section | 0.950 | 0.752 | 0.933       | **adopted** |

The first two lost because `chunkdown` packs small neighbouring sections into one chunk whose
heading path is only the first heading. The embedded text is heading path plus content, so the
other section titles dropped out, and those titles carry most of the meaning for a German question
about an English page. Overlap did not help. The adopted adapter splits every `chunkdown` chunk at
its inner headings, so each section is its own passage with its full heading path. `chunkdown`
still parses, sizes and splits oversized sections. 446 passages, 823 characters on average (S3:
467 and 859). One question flipped each way (fixed q02, broke q51); returned characters per
question fell from 7,111 to 6,621.

## Sources

- [chunkdown on GitHub](https://github.com/zirkelc/chunkdown) and its README (3.6.2)
- [chonkiejs on GitHub](https://github.com/feyninc/chonkiejs)
- [LangChain text splitters](https://docs.langchain.com/oss/python/integrations/splitters/recursive_text_splitter)
- [LlamaIndex node parser modules](https://developers.llamaindex.ai/python/framework/module_guides/loading/node_parsers/modules/)
- LlamaIndex source (main, checked 2026-12-04):
  [`SentenceSplitter`](https://github.com/run-llama/llama_index/blob/main/llama-index-core/llama_index/core/node_parser/text/sentence.py),
  [`MarkdownNodeParser`](https://github.com/run-llama/llama_index/blob/main/llama-index-core/llama_index/core/node_parser/file/markdown.py),
  [`Settings`](https://github.com/run-llama/llama_index/blob/main/llama-index-core/llama_index/core/settings.py),
  [`constants`](https://github.com/run-llama/llama_index/blob/main/llama-index-core/llama_index/core/constants.py)
- [LangChain JS text splitters source](https://github.com/langchain-ai/langchainjs/blob/main/libs/langchain-textsplitters/src/text_splitter.ts)
- [Chroma: evaluating chunking strategies](https://www.trychroma.com/research/evaluating-chunking)
- [CodeQL js/polynomial-redos](https://codeql.github.com/codeql-query-help/javascript/js-polynomial-redos/)
