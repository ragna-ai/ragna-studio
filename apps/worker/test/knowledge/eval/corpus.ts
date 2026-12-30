import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { CORPUS_LANGUAGES, QUESTION_KINDS } from './eval.types';
import type {
  CorpusDocument,
  CorpusLanguage,
  EvalInputs,
  EvalQuestion,
  QuestionKind,
} from './eval.types';
import { assertEachSpanOccursOnce } from './spans';

const MANIFEST_FILE = 'manifest.json';
const QUESTIONS_FILE = 'questions.json';
const README_FILE = 'README.md';
const EXPECTED_QUESTION_COUNT = 120;

interface ManifestEntry {
  file: string;
  language: CorpusLanguage;
  sourceUrl: string;
  license: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isCorpusLanguage(value: unknown): value is CorpusLanguage {
  return CORPUS_LANGUAGES.some((language) => language === value);
}

function isQuestionKind(value: unknown): value is QuestionKind {
  return QUESTION_KINDS.some((kind) => kind === value);
}

function parseManifestEntry(raw: unknown, index: number): ManifestEntry {
  const where = `${MANIFEST_FILE} entry ${index}`;
  if (!isRecord(raw)) throw new Error(`${where} is not an object`);
  const { file, language, sourceUrl, license } = raw;
  if (!isNonEmptyString(file)) throw new Error(`${where}: "file" is missing`);
  if (!isCorpusLanguage(language)) throw new Error(`${where}: "language" must be de or en`);
  if (!isNonEmptyString(sourceUrl)) throw new Error(`${where}: "sourceUrl" is missing`);
  if (!isNonEmptyString(license)) throw new Error(`${where}: "license" is missing`);
  return { file, language, sourceUrl, license };
}

function parseQuestion(raw: unknown, index: number): EvalQuestion {
  const where = `${QUESTIONS_FILE} entry ${index}`;
  if (!isRecord(raw)) throw new Error(`${where} is not an object`);
  const { id, kind, language, question, answers } = raw;
  if (!isNonEmptyString(id)) throw new Error(`${where}: "id" is missing`);
  if (!isQuestionKind(kind)) throw new Error(`${where} (${id}): unknown "kind"`);
  if (!isCorpusLanguage(language)) throw new Error(`${where} (${id}): "language" must be de or en`);
  if (!isNonEmptyString(question)) throw new Error(`${where} (${id}): "question" is missing`);
  if (!Array.isArray(answers) || answers.length === 0 || !answers.every(isNonEmptyString)) {
    throw new Error(`${where} (${id}): "answers" must be a list of non-empty strings`);
  }
  return { id, kind, language, question, answers };
}

function parseJsonList<T>(
  text: string,
  fileName: string,
  parseItem: (raw: unknown, index: number) => T,
): T[] {
  const parsed: unknown = JSON.parse(text);
  if (!Array.isArray(parsed)) throw new Error(`${fileName} must hold a list`);
  return parsed.map(parseItem);
}

function hashInputs(parts: { name: string; content: string }[]): string {
  const hash = createHash('sha256');
  for (const part of parts) {
    hash.update(`${part.name}\0${part.content}\0`);
  }
  return hash.digest('hex');
}

/** Loads corpus, manifest and questions, and stops when a label does not match the corpus. */
export async function loadEvalInputs(evalDirectory: string): Promise<EvalInputs> {
  const corpusDirectory = join(evalDirectory, 'corpus');
  const manifestText = await readFile(join(corpusDirectory, MANIFEST_FILE), 'utf8');
  const questionsText = await readFile(join(evalDirectory, QUESTIONS_FILE), 'utf8');

  const manifest = parseJsonList(manifestText, MANIFEST_FILE, parseManifestEntry);
  const questions = parseJsonList(questionsText, QUESTIONS_FILE, parseQuestion);

  const markdownFiles = (await readdir(corpusDirectory))
    .filter((file) => file.endsWith('.md') && file !== README_FILE)
    .sort();
  const manifestFiles = manifest.map((entry) => entry.file).sort();
  if (markdownFiles.join() !== manifestFiles.join()) {
    throw new Error(
      `${MANIFEST_FILE} and the Markdown files in corpus/ do not list the same files`,
    );
  }

  const documents: CorpusDocument[] = [];
  for (const entry of manifest) {
    const text = await readFile(join(corpusDirectory, entry.file), 'utf8');
    documents.push({ ...entry, text });
  }

  if (new Set(questions.map((question) => question.id)).size !== questions.length) {
    throw new Error(`${QUESTIONS_FILE} has duplicate ids`);
  }
  if (questions.length !== EXPECTED_QUESTION_COUNT) {
    throw new Error(
      `${QUESTIONS_FILE} must hold ${EXPECTED_QUESTION_COUNT} questions, found ${questions.length}`,
    );
  }
  assertEachSpanOccursOnce(questions, documents);

  const inputsHash = hashInputs([
    ...[...documents]
      .sort((a, b) => a.file.localeCompare(b.file))
      .map((document) => ({ name: document.file, content: document.text })),
    { name: MANIFEST_FILE, content: manifestText },
    { name: QUESTIONS_FILE, content: questionsText },
  ]);

  return { documents, questions, inputsHash };
}
