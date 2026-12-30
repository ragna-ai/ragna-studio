import type { AnyFieldApi } from '@tanstack/vue-form';

export function isFieldErrorVisible(
  field: AnyFieldApi,
  submissionAttempts: number,
): boolean {
  const { errors, isBlurred } = field.state.meta;
  return errors.length > 0 && (isBlurred || submissionAttempts > 0);
}

export function fieldMessageId(field: AnyFieldApi): string {
  return `${field.name}-message`;
}
