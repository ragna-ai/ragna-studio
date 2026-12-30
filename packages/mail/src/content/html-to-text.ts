import { logger } from '@repo/logger';
import { removeExcessiveWhitespace, truncate } from '@repo/utils';
import EmailReplyParser from 'email-reply-parser';
import { htmlToMarkdown as convertWithMdream } from 'mdream';
import { EXCLUDED_SELECTORS } from './excluded-selectors';

const WORD_WRAP_WIDTH = 130;
// email-reply-parser's header regexes are quadratic, so cap the input.
const MAX_PARSED_TEXT_LENGTH = 20_000;

// The lookbehinds and `:[^\r\n]+` keep matching linear and prevent quadratic backtracking.
const FORWARDED_CONTENT_PATTERNS = [
  /(?:\r?\n|\r)?(?<![-_])(?:-{3,}|_{3,})\s*Forwarded message\s*(?:-{3,}|_{3,})/i,
  /(?:\r?\n|\r)?(?<![-_])(?:-{3,}|_{3,})\s*Forward(?:ed)?(?:\s*message)?(?:-{3,}|_{3,})/i,
  /(?:^|\r?\n)From:[^\r\n]+(?:\r?\n(?:Date|Sent|To|Cc|Bcc|Subject):[^\r\n]+){2,}/im,
  /(?:\r?\n|\r)?Begin forwarded message:/im,
  /(?:\r?\n|\r)?Original Message/i,
];

export function stripForwardedContent(text: string): string {
  for (const pattern of FORWARDED_CONTENT_PATTERNS) {
    const parts = text.split(pattern);
    if (parts.length > 1) {
      return removeExcessiveWhitespace(parts[0]);
    }
  }

  return text;
}

export type EmailToContentOptions = {
  maxLength?: number;
  includeReply?: boolean;
  includeForwarded?: boolean;
};

/** Drops images and link targets, which shrinks HTML emails drastically. A failure yields ''. */
export function htmlToText(html: string): string {
  try {
    return convertWithMdream(html, {
      format: 'text',
      wrapWidth: WORD_WRAP_WIDTH,
      filter: { exclude: [...EXCLUDED_SELECTORS, 'img'] },
    }).trim();
  } catch (error) {
    logger.error('Failed to convert email HTML to text', error);
    return '';
  }
}

export function parseReply(plainText: string) {
  const parser = new EmailReplyParser().read(plainText);
  const result = parser.getVisibleText();
  return result;
}

export interface EmailBody {
  textBody: string | null;
  htmlBody: string | null;
}

export function emailBodyToText(
  body: EmailBody,
  { maxLength = 2000, includeReply = false, includeForwarded = false }: EmailToContentOptions = {},
): string | null {
  let emailText = '';

  if (body.htmlBody?.trim()) {
    emailText = htmlToText(body.htmlBody);
  } else if (body.textBody?.trim()) {
    emailText = body.textBody;
  } else {
    return null;
  }

  emailText = removeExcessiveWhitespace(emailText).slice(0, MAX_PARSED_TEXT_LENGTH);

  if (includeReply !== true) {
    emailText = parseReply(emailText);
  }

  if (includeForwarded !== true) {
    emailText = stripForwardedContent(emailText);
  }

  emailText = removeExcessiveWhitespace(emailText);

  return maxLength ? truncate(emailText, maxLength) : emailText;
}
