import type { EvalReport } from './eval.types';

/** Exact two-sided McNemar test: a binomial sign test on the questions that flipped. */
export function exactMcNemarPValue(fixedCount: number, brokenCount: number): number {
  const flips = fixedCount + brokenCount;
  if (flips === 0) return 1;

  const smaller = Math.min(fixedCount, brokenCount);
  let probability = 0.5 ** flips;
  let cumulative = 0;
  for (let successes = 0; successes <= smaller; successes++) {
    cumulative += probability;
    probability = (probability * (flips - successes)) / (successes + 1);
  }
  return Math.min(1, 2 * cumulative);
}

export interface Comparison {
  /** Missed in the reference report, hit in the candidate. */
  fixed: string[];
  /** Hit in the reference report, missed in the candidate. */
  broken: string[];
  pValue: number;
}

export function compareReports(reference: EvalReport, candidate: EvalReport): Comparison {
  if (reference.inputsHash !== candidate.inputsHash) {
    throw new Error(
      'The reports have different input hashes: corpus or questions changed, so they are not comparable',
    );
  }

  const referenceHits = new Map(reference.questions.map((result) => [result.id, result.hit]));
  const fixed: string[] = [];
  const broken: string[] = [];

  for (const result of candidate.questions) {
    const referenceHit = referenceHits.get(result.id);
    if (referenceHit === undefined) {
      throw new Error(`Question ${result.id} is missing in the reference report`);
    }
    if (!referenceHit && result.hit) fixed.push(result.id);
    if (referenceHit && !result.hit) broken.push(result.id);
  }

  return { fixed, broken, pValue: exactMcNemarPValue(fixed.length, broken.length) };
}
