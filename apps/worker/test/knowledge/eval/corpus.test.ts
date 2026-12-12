import { describe, expect, it } from 'bun:test';
import { loadEvalInputs } from './corpus';
import { languagePairOf } from './spans';

const EVAL_DIRECTORY = import.meta.dir;

describe('the committed corpus and questions', () => {
  it('loads with every span found exactly once', async () => {
    const inputs = await loadEvalInputs(EVAL_DIRECTORY);
    expect(inputs.questions).toHaveLength(120);
    expect(inputs.inputsHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('covers every language pair and question kind', async () => {
    const { questions, documents } = await loadEvalInputs(EVAL_DIRECTORY);
    const pairs = new Set(questions.map((question) => languagePairOf(question, documents)));
    expect([...pairs].sort()).toEqual(['de→de', 'de→en', 'en→de', 'en→en']);
    const kinds = new Set(questions.map((question) => question.kind));
    expect(kinds.size).toBe(4);
  });

  it('marks cross-language questions as the ones asked in the other language', async () => {
    const { questions, documents } = await loadEvalInputs(EVAL_DIRECTORY);
    for (const question of questions) {
      const [asked, answered] = languagePairOf(question, documents).split('→');
      expect(question.kind === 'cross-language').toBe(asked !== answered);
    }
  });
});
