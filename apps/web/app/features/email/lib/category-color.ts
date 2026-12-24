import type { AgentMarkTone } from '@repo/ai/client';

/** The tones a category can have, in the order they are offered. */
export const CATEGORY_TONES = [
  'sage',
  'ochre',
  'clay',
  'dusk',
  'plum',
  'rose',
  'stone',
] as const satisfies readonly AgentMarkTone[];

export type CategoryTone = (typeof CATEGORY_TONES)[number];

/** A category stores a hex colour, not a tone name. */
export const CATEGORY_TONE_HEX: Record<CategoryTone, string> = {
  sage: '#3F6B47',
  ochre: '#9A5B0F',
  clay: '#9C4A2A',
  dusk: '#4B609C',
  plum: '#7E4F85',
  rose: '#9B454F',
  stone: '#675F55',
};

export const DEFAULT_CATEGORY_COLOR = CATEGORY_TONE_HEX.stone;

/** Undefined for a stored colour that is none of the offered ones. */
export function findCategoryTone(color: string): CategoryTone | undefined {
  const wanted = color.toLowerCase();
  return CATEGORY_TONES.find(
    (tone) => CATEGORY_TONE_HEX[tone].toLowerCase() === wanted,
  );
}
