import { RETRIEVE_LIMIT } from './eval.types';
import type { EvalQuestion, EvalReport, MetricSummary, QuestionResult } from './eval.types';
import { containsSpan } from './spans';

const MISS_PASSAGES_KEPT = 3;
const MISS_PASSAGE_MAX_CHARS = 300;

export function scoreQuestion(
  question: EvalQuestion,
  passages: string[],
  languagePair: string,
): QuestionResult {
  const firstHitIndex = passages.findIndex((passage) =>
    question.answers.some((span) => containsSpan(passage, span)),
  );
  const spansFound = question.answers.filter((span) =>
    passages.some((passage) => containsSpan(passage, span)),
  );
  const hit = firstHitIndex !== -1;

  return {
    id: question.id,
    kind: question.kind,
    languagePair,
    hit,
    recall: spansFound.length / question.answers.length,
    reciprocalRank: hit ? 1 / (firstHitIndex + 1) : 0,
    charsReturned: passages.reduce((total, passage) => total + passage.length, 0),
    topPassages: hit
      ? []
      : passages
          .slice(0, MISS_PASSAGES_KEPT)
          .map((passage) => passage.slice(0, MISS_PASSAGE_MAX_CHARS)),
  };
}

function mean(values: number[]): number {
  return values.length === 0 ? 0 : values.reduce((sum, value) => sum + value, 0) / values.length;
}

export function summarize(results: QuestionResult[]): MetricSummary {
  return {
    questions: results.length,
    hitAtLimit: mean(results.map((result) => (result.hit ? 1 : 0))),
    recallAtLimit: mean(results.map((result) => result.recall)),
    mrrAtLimit: mean(results.map((result) => result.reciprocalRank)),
    averageCharsReturned: mean(results.map((result) => result.charsReturned)),
  };
}

function summarizeBy(
  results: QuestionResult[],
  groupOf: (result: QuestionResult) => string,
): Record<string, MetricSummary> {
  const groups = new Map<string, QuestionResult[]>();
  for (const result of results) {
    const group = groupOf(result);
    groups.set(group, [...(groups.get(group) ?? []), result]);
  }
  return Object.fromEntries(
    [...groups.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([group, groupResults]) => [group, summarize(groupResults)]),
  );
}

export interface BuildReportInput {
  engineId: string;
  embeddingModelId: string;
  inputsHash: string;
  results: QuestionResult[];
}

export function buildReport(input: BuildReportInput): EvalReport {
  return {
    engineId: input.engineId,
    embeddingModelId: input.embeddingModelId,
    inputsHash: input.inputsHash,
    limit: RETRIEVE_LIMIT,
    overall: summarize(input.results),
    byKind: summarizeBy(input.results, (result) => result.kind),
    byLanguagePair: summarizeBy(input.results, (result) => result.languagePair),
    questions: input.results,
  };
}
