export type QuestionKind = 'paraphrase' | 'exact-term' | 'section' | 'cross-language';
export type CorpusLanguage = 'de' | 'en';

export const QUESTION_KINDS: readonly QuestionKind[] = [
  'paraphrase',
  'exact-term',
  'section',
  'cross-language',
];
export const CORPUS_LANGUAGES: readonly CorpusLanguage[] = ['de', 'en'];

/** Passages that count for a question: the eval asks for this many and no more. */
export const RETRIEVE_LIMIT = 8;

export interface EvalQuestion {
  id: string;
  kind: QuestionKind;
  /** Language of the question text itself. */
  language: CorpusLanguage;
  question: string;
  /** Short verbatim spans from the corpus. A passage containing one is a hit. */
  answers: string[];
}

export interface CorpusDocument {
  file: string;
  language: CorpusLanguage;
  sourceUrl: string;
  license: string;
  text: string;
}

export interface EvalInputs {
  documents: CorpusDocument[];
  questions: EvalQuestion[];
  /** sha256 over corpus files, manifest and questions.json. */
  inputsHash: string;
}

export interface QuestionResult {
  id: string;
  kind: QuestionKind;
  /** Question language, an arrow, then the document language of the first answer span. */
  languagePair: string;
  hit: boolean;
  /** Share of the question's spans found in the returned passages. */
  recall: number;
  /** 1 / rank of the first passage containing a span, 0 when none does. */
  reciprocalRank: number;
  charsReturned: number;
  /** Truncated top passages, kept for misses only. */
  topPassages: string[];
}

export interface MetricSummary {
  questions: number;
  hitAtLimit: number;
  recallAtLimit: number;
  mrrAtLimit: number;
  averageCharsReturned: number;
}

export interface EvalReport {
  engineId: string;
  embeddingModelId: string;
  inputsHash: string;
  limit: number;
  overall: MetricSummary;
  byKind: Record<string, MetricSummary>;
  byLanguagePair: Record<string, MetricSummary>;
  questions: QuestionResult[];
}
