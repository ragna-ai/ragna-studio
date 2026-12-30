import { lexer } from 'marked';
import type { MarkedToken, Token } from 'marked';

export type { Token, Tokens } from 'marked';

/** marked's `Generic` token has a string `type` that defeats narrowing; it can't occur without custom extensions. */
export function asMarkedToken(token: Token): MarkedToken {
  return token as MarkedToken;
}

export function parseMarkdownTokens(markdown: string): Token[] {
  return lexer(markdown);
}

export interface InlineSpan {
  text: string;
  bold?: boolean;
  italic?: boolean;
  strike?: boolean;
  code?: boolean;
  linkHref?: string;
}

// A link renders as one span.
function innerPlainText(tokens: Token[] | undefined): string {
  if (!tokens) {
    return '';
  }

  return tokens
    .map((rawToken) => {
      const token = asMarkedToken(rawToken);
      switch (token.type) {
        case 'text':
        case 'escape':
        case 'codespan':
          return token.text;
        case 'strong':
        case 'em':
        case 'del':
          return innerPlainText(token.tokens);
        case 'link':
        case 'image':
          return token.text;
        case 'br':
          return '\n';
        default:
          return token.raw;
      }
    })
    .join('');
}

function flattenInlineToken(rawToken: Token, style: Omit<InlineSpan, 'text'>): InlineSpan[] {
  const token = asMarkedToken(rawToken);

  switch (token.type) {
    case 'text':
    case 'escape':
      // A soft break renders as a space, as in CommonMark.
      return [{ text: token.text.replace(/\n/g, ' '), ...style }];
    case 'strong':
      return flattenInline(token.tokens, { ...style, bold: true });
    case 'em':
      return flattenInline(token.tokens, { ...style, italic: true });
    case 'del':
      return flattenInline(token.tokens, { ...style, strike: true });
    case 'codespan':
      return [{ text: token.text, ...style, code: true }];
    case 'link':
      return [{ text: innerPlainText(token.tokens) || token.text, ...style, linkHref: token.href }];
    case 'image':
      // No image support: keep the alt text or URL.
      return [{ text: token.text || token.href, ...style }];
    case 'br':
      return [{ text: '\n', ...style }];
    case 'html':
      return [];
    default:
      return token.raw ? [{ text: token.raw, ...style }] : [];
  }
}

export function flattenInline(
  tokens: Token[] | undefined,
  style: Omit<InlineSpan, 'text'> = {},
): InlineSpan[] {
  if (!tokens) {
    return [];
  }

  return tokens.flatMap((token) => flattenInlineToken(token, style));
}
