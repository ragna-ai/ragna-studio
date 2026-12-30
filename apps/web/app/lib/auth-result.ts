import type { AuthResult } from '@repo/auth/client';

export function unwrapAuthResult<T>(
  result: AuthResult<T>,
  fallbackMessage: string,
): T {
  if (result.error || result.data === null) {
    throw new Error(result.error?.message ?? fallbackMessage);
  }
  return result.data;
}
