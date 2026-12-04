import { describe, expect, it } from 'bun:test';
import type { EvalQuestion, QuestionResult } from './eval.types';
import { buildReport, scoreQuestion, summarize } from './metrics';

const question: EvalQuestion = {
  id: 'q1',
  kind: 'section',
  language: 'en',
  question: 'how',
  answers: ['first span', 'second span'],
};

function resultOf(overrides: Partial<QuestionResult>): QuestionResult {
  return {
    id: 'q',
    kind: 'paraphrase',
    languagePair: 'en→en',
    hit: false,
    recall: 0,
    reciprocalRank: 0,
    charsReturned: 0,
    topPassages: [],
    ...overrides,
  };
}

describe('scoreQuestion', () => {
  it('scores hit, recall and reciprocal rank from the ranked passages', () => {
    const passages = ['nothing', 'the first   span here', 'and the second span'];
    const result = scoreQuestion(question, passages, 'en→en');
    expect(result.hit).toBe(true);
    expect(result.recall).toBe(1);
    expect(result.reciprocalRank).toBe(1 / 2);
    expect(result.charsReturned).toBe(passages.join('').length);
    expect(result.topPassages).toEqual([]);
  });

  it('counts only the spans found for recall', () => {
    const result = scoreQuestion(question, ['has second span'], 'en→en');
    expect(result.hit).toBe(true);
    expect(result.recall).toBe(0.5);
    expect(result.reciprocalRank).toBe(1);
  });

  it('keeps truncated top passages for a miss', () => {
    const passages = ['a'.repeat(500), 'b', 'c', 'd'];
    const result = scoreQuestion(question, passages, 'en→en');
    expect(result.hit).toBe(false);
    expect(result.recall).toBe(0);
    expect(result.reciprocalRank).toBe(0);
    expect(result.topPassages).toHaveLength(3);
    expect(result.topPassages[0]?.length).toBeLessThan(500);
  });
});

describe('summarize', () => {
  it('averages the metrics over the results', () => {
    const summary = summarize([
      resultOf({ hit: true, recall: 1, reciprocalRank: 1, charsReturned: 100 }),
      resultOf({ hit: false, recall: 0, reciprocalRank: 0, charsReturned: 300 }),
    ]);
    expect(summary).toEqual({
      questions: 2,
      hitAtLimit: 0.5,
      recallAtLimit: 0.5,
      mrrAtLimit: 0.5,
      averageCharsReturned: 200,
    });
  });
});

describe('buildReport', () => {
  it('groups results per kind and per language pair', () => {
    const results = [
      resultOf({ id: 'a', kind: 'paraphrase', languagePair: 'en→en', hit: true, recall: 1 }),
      resultOf({ id: 'b', kind: 'exact-term', languagePair: 'de→en', hit: false }),
      resultOf({ id: 'c', kind: 'paraphrase', languagePair: 'de→en', hit: true, recall: 1 }),
    ];
    const report = buildReport({
      engineId: 'legacy',
      embeddingModelId: 'model',
      inputsHash: 'hash',
      results,
    });
    expect(report.overall.questions).toBe(3);
    expect(report.byKind.paraphrase?.hitAtLimit).toBe(1);
    expect(report.byKind['exact-term']?.hitAtLimit).toBe(0);
    expect(report.byLanguagePair['de→en']?.questions).toBe(2);
    expect(report.limit).toBe(8);
  });
});
