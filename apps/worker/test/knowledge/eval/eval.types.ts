export type QuestionKind = 'paraphrase' | 'exact-term' | 'section' | 'cross-language';
export type CorpusLanguage = 'de' | 'en';

export const QUESTION_KINDS: readonly QuestionKind[] = [
  'paraphrase',
  'exact-term',
  'section',
  'cross-language',
];
export const CORPUS_LANGUAGES: readonly CorpusLanguage[] = ['de', 'en'];

/** The eval asks for this many passages. */
export const RETRIEVE_LIMIT = 8;

export interface EvalQuestion {
  id: string;
  kind: QuestionKind;
  /** Of the question text. */
  language: CorpusLanguage;
  question: string;
  /** Verbatim spans; a passage containing one is a hit. */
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
  languagePair: string;
  hit: boolean;
  recall: number;
  /** 1 / rank of the first hit, 0 when none. */
  reciprocalRank: number;
  charsReturned: number;
  /** Kept for misses only. */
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
