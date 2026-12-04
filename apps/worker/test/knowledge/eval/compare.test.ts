import { describe, expect, it } from 'bun:test';
import { compareReports, exactMcNemarPValue } from './compare';
import type { EvalReport, QuestionResult } from './eval.types';
import { buildReport } from './metrics';

describe('exactMcNemarPValue', () => {
  it('is 1 when nothing flipped', () => {
    expect(exactMcNemarPValue(0, 0)).toBe(1);
  });

  it('is 1 for an even split', () => {
    expect(exactMcNemarPValue(3, 3)).toBe(1);
  });

  it('matches the exact two-sided binomial test', () => {
    expect(exactMcNemarPValue(0, 5)).toBeCloseTo(0.0625, 10);
    expect(exactMcNemarPValue(5, 0)).toBeCloseTo(0.0625, 10);
    expect(exactMcNemarPValue(1, 9)).toBeCloseTo(0.021484375, 10);
  });
});

function resultOf(id: string, hit: boolean): QuestionResult {
  return {
    id,
    kind: 'paraphrase',
    languagePair: 'en→en',
    hit,
    recall: hit ? 1 : 0,
    reciprocalRank: hit ? 1 : 0,
    charsReturned: 10,
    topPassages: [],
  };
}

function reportOf(inputsHash: string, hits: Record<string, boolean>): EvalReport {
  return buildReport({
    engineId: 'legacy',
    embeddingModelId: 'model',
    inputsHash,
    results: Object.entries(hits).map(([id, hit]) => resultOf(id, hit)),
  });
}

describe('compareReports', () => {
  it('lists fixed and broken questions and the p-value', () => {
    const reference = reportOf('h', { a: false, b: true, c: true, d: false });
    const candidate = reportOf('h', { a: true, b: false, c: true, d: false });
    const comparison = compareReports(reference, candidate);
    expect(comparison.fixed).toEqual(['a']);
    expect(comparison.broken).toEqual(['b']);
    expect(comparison.pValue).toBe(1);
  });

  it('shows no flips for a report against itself', () => {
    const report = reportOf('h', { a: true, b: false });
    const comparison = compareReports(report, report);
    expect(comparison.fixed).toEqual([]);
    expect(comparison.broken).toEqual([]);
  });

  it('refuses reports with different input hashes', () => {
    const reference = reportOf('one', { a: true });
    const candidate = reportOf('two', { a: true });
    expect(() => compareReports(reference, candidate)).toThrow(/hash/);
  });

  it('refuses reports with different questions', () => {
    const reference = reportOf('h', { a: true });
    const candidate = reportOf('h', { b: true });
    expect(() => compareReports(reference, candidate)).toThrow(/Question b is missing/);
  });
});
