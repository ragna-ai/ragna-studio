import type { UserLocale } from '@repo/utils';

export interface TransactionalAction {
  label: string;
  url: string;
}

/** The preheader is the first paragraph. */
export interface TransactionalContent {
  subject: string;
  preheader: string;
  heading: string;
  paragraphs: string[];
  action?: TransactionalAction;
  /** Completes "This email was sent to {address} …". */
  footerReason: string;
}

/** A missing language fails type-check. */
export type LocalizedContent<Variables> = Record<
  UserLocale,
  (variables: Variables) => TransactionalContent
>;
