const HTML_TAG_PATTERN = /<[^>]*>/g;

/** Search snippets are never trusted as HTML. Highlighting is redone client-side. */
export function stripMarkup(text: string): string {
  return text.replace(HTML_TAG_PATTERN, '');
}

export interface HighlightSegment {
  text: string;
  matched: boolean;
}

function escapeForRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function splitForHighlight(
  text: string,
  query: string,
): HighlightSegment[] {
  const trimmedQuery = query.trim();
  if (!trimmedQuery) {
    return [{ text, matched: false }];
  }

  const pattern = new RegExp(`(${escapeForRegExp(trimmedQuery)})`, 'gi');
  const lowerQuery = trimmedQuery.toLowerCase();

  return text
    .split(pattern)
    .filter((part) => part.length > 0)
    .map((part) => ({
      text: part,
      matched: part.toLowerCase() === lowerQuery,
    }));
}
