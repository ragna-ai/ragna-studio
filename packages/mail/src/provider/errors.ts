import { isVendorErrorKind } from '@repo/integrations/http';

/** The token was rejected, unlike a transient 429/5xx. */
export function isMailAuthError(error: unknown): boolean {
  return isVendorErrorKind(error, 'auth');
}

export function isMailNotFoundError(error: unknown): boolean {
  return isVendorErrorKind(error, 'not_found');
}
