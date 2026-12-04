import { describe, expect, it } from 'bun:test';
import type { CorpusDocument, EvalQuestion } from './eval.types';
import {
  assertEachSpanOccursOnce,
  containsSpan,
  languagePairOf,
  normalizeWhitespace,
} from './spans';

function documentOf(file: string, language: 'de' | 'en', text: string): CorpusDocument {
  return { file, language, sourceUrl: 'https://example.com', license: 'test', text };
}

function questionOf(id: string, answers: string[], language: 'de' | 'en' = 'en'): EvalQuestion {
  return { id, kind: 'exact-term', language, question: 'q', answers };
}

describe('normalizeWhitespace', () => {
  it('collapses runs of spaces, tabs and line breaks and trims', () => {
    expect(normalizeWhitespace('  a \n\n b\t c  ')).toBe('a b c');
  });
});

describe('containsSpan', () => {
  it('finds a span across a line break in the passage', () => {
    expect(containsSpan('The agent gets\nonly a list.', 'agent gets only a list')).toBe(true);
  });

  it('does not match a different casing', () => {
    expect(containsSpan('Port the API', 'port the api')).toBe(false);
  });
});

describe('assertEachSpanOccursOnce', () => {
  const documents = [
    documentOf('a.md', 'en', 'Alpha beta.\n\nGamma   delta.'),
    documentOf('b.md', 'de', 'Epsilon zeta. Alpha beta.'),
  ];

  it('accepts spans that occur exactly once, even across whitespace differences', () => {
    const questions = [questionOf('q1', ['Gamma delta.', 'Epsilon zeta.'])];
    expect(() => assertEachSpanOccursOnce(questions, documents)).not.toThrow();
  });

  it('names the question and span when a span is missing', () => {
    const questions = [questionOf('q7', ['Omega'])];
    expect(() => assertEachSpanOccursOnce(questions, documents)).toThrow(/q7.*"Omega".*not found/);
  });

  it('names the question and span when a span occurs in two places', () => {
    const questions = [questionOf('q3', ['Alpha beta.'])];
    expect(() => assertEachSpanOccursOnce(questions, documents)).toThrow(
      /q3.*"Alpha beta\.".*2 times/,
    );
  });

  it('counts overlapping occurrences inside one document', () => {
    const questions = [questionOf('q4', ['aa'])];
    expect(() => assertEachSpanOccursOnce(questions, [documentOf('c.md', 'en', 'aaa')])).toThrow(
      /2 times/,
    );
  });
});

describe('languagePairOf', () => {
  const documents = [
    documentOf('a.md', 'en', 'Alpha beta.'),
    documentOf('b.md', 'de', 'Epsilon zeta.'),
  ];

  it('joins the question language with the document language of the first span', () => {
    const question = questionOf('q1', ['Epsilon zeta.', 'Alpha beta.'], 'en');
    expect(languagePairOf(question, documents)).toBe('en→de');
  });
});
