import { describe, expect, it } from 'vitest';
import { revertCategoryChanges } from '~/features/email/lib/categories/category-changes';
import {
  CATEGORY_TONE_HEX,
  CATEGORY_TONES,
  findCategoryTone,
} from '~/features/email/lib/categories/category-color';
import { findCategoryNameProblem } from '~/features/email/lib/categories/category-name';
import { categorySaveState } from '~/features/email/lib/categories/category-save-state';
import type { EmailCategory } from '~/features/email/types';

describe('findCategoryNameProblem', () => {
  it('takes a name no other category has', () => {
    expect(findCategoryNameProblem('Invoices', ['FYI'])).toBeNull();
  });

  it.each(['', '   '])('refuses %j as empty', (name) => {
    expect(findCategoryNameProblem(name, [])).toBe('empty');
  });

  it('finds a used name whatever its capitals and outer spaces', () => {
    expect(findCategoryNameProblem(' anfragen ', ['Anfragen '])).toBe(
      'duplicate',
    );
  });

  // The caller leaves the category itself out, so it can change its own capitals.
  it('lets a category recapitalise its own name', () => {
    expect(findCategoryNameProblem('Anfragen', [])).toBeNull();
  });
});

describe('category colour', () => {
  it.each(CATEGORY_TONES)('reads %s back from its hex', (tone) => {
    expect(findCategoryTone(CATEGORY_TONE_HEX[tone])).toBe(tone);
    expect(findCategoryTone(CATEGORY_TONE_HEX[tone].toLowerCase())).toBe(tone);
  });

  it('has no tone for another stored colour', () => {
    expect(findCategoryTone('#000000')).toBeUndefined();
  });
});

describe('categorySaveState', () => {
  it('says nothing before any description was edited', () => {
    expect(categorySaveState([undefined, undefined])).toBeUndefined();
  });

  it('is saving while one description saves', () => {
    expect(categorySaveState(['saved', 'saving', undefined])).toBe('saving');
  });

  it('is saved after a save', () => {
    expect(categorySaveState([undefined, 'saved'])).toBe('saved');
  });

  it('says nothing while any description has failed', () => {
    expect(categorySaveState(['saved', 'saving', 'failed'])).toBeUndefined();
  });
});

describe('revertCategoryChanges', () => {
  const previous: EmailCategory = {
    id: 'c1',
    accountId: 'a1',
    name: 'Invoices',
    description: '',
    color: '#675F55',
    autoDraft: false,
    createdAt: '2026-01-01T12:00:00.000Z',
    updatedAt: '2026-01-01T12:00:00.000Z',
  };

  it('takes back the refused field only', () => {
    const current = { ...previous, name: 'Bills', autoDraft: true };

    const reverted = revertCategoryChanges(
      current,
      { name: 'Bills' },
      previous,
    );

    expect(reverted).toEqual({ ...previous, autoDraft: true });
  });

  it('keeps a field that was changed again since', () => {
    const current = { ...previous, name: 'Receipts' };

    const reverted = revertCategoryChanges(
      current,
      { name: 'Bills' },
      previous,
    );

    expect(reverted.name).toBe('Receipts');
  });
});
