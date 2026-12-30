import type { LocationQueryValue } from 'vue-router';

export function firstQueryValue(
  value: LocationQueryValue | LocationQueryValue[] | undefined,
): string | null {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw ?? null;
}
