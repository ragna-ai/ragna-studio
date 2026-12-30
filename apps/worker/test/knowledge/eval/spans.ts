import type { CorpusDocument, EvalQuestion } from './eval.types';

export function normalizeWhitespace(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

export function containsSpan(passage: string, span: string): boolean {
  return normalizeWhitespace(passage).includes(normalizeWhitespace(span));
}

function countOccurrences(text: string, span: string): number {
  let count = 0;
  let from = text.indexOf(span);
  while (from !== -1) {
    count += 1;
    from = text.indexOf(span, from + 1);
  }
  return count;
}

/** Every span must occur exactly once in the corpus. */
export function assertEachSpanOccursOnce(
  questions: EvalQuestion[],
  documents: CorpusDocument[],
): void {
  const normalizedTexts = documents.map((document) => normalizeWhitespace(document.text));

  for (const question of questions) {
    for (const span of question.answers) {
      const normalizedSpan = normalizeWhitespace(span);
      const occurrences = normalizedTexts.reduce(
        (total, text) => total + countOccurrences(text, normalizedSpan),
        0,
      );
      if (occurrences === 0) {
        throw new Error(`Question ${question.id}: span "${span}" not found in the corpus`);
      }
      if (occurrences > 1) {
        throw new Error(
          `Question ${question.id}: span "${span}" found ${occurrences} times in the corpus, it must be unique`,
        );
      }
    }
  }
}

export function languagePairOf(question: EvalQuestion, documents: CorpusDocument[]): string {
  const firstSpan = question.answers[0];
  const owner = documents.find((document) =>
    firstSpan === undefined ? false : containsSpan(document.text, firstSpan),
  );
  if (!owner) {
    throw new Error(`Question ${question.id}: first span is not in any corpus document`);
  }
  return `${question.language}→${owner.language}`;
}
