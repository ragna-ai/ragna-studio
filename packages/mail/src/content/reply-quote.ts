// Rendered read-only, never in the editor. Sanitized here for every producer.

import type { MailAddress } from '../provider/mail-provider';
import { formatMailAddress } from './mail-address-display';
import { sanitizeQuotedHtml } from './sanitize-html';

export interface ReplyQuoteSourceMessage {
  from: MailAddress;
  date: Date;
  html: string;
}

export interface DraftContentWithQuote {
  content: string;
  text: string;
  quotedHtml: string | null;
  quotedText: string | null;
}

/** The one place that rejoins the quote with the user's text. */
export function joinDraftContentWithQuote({
  content,
  text,
  quotedHtml,
  quotedText,
}: DraftContentWithQuote): { html: string; text: string } {
  return {
    html: content + (quotedHtml ?? ''),
    text: [text, quotedText].filter(Boolean).join('\n\n'),
  };
}

export function buildReplyQuoteHtml(message: ReplyQuoteSourceMessage): string {
  const header = `<p>On ${formatQuoteDate(message.date)}, ${escapeHtml(formatMailAddress(message.from))} wrote:</p>`;
  return `${header}<blockquote>${sanitizeQuotedHtml(message.html)}</blockquote>`;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatQuoteDate(date: Date): string {
  return date.toLocaleString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}
