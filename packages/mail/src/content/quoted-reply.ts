// Best-effort: cuts from "On ... wrote:" and trims a trailing `>` run. Localized clients may leave quotes.

const QUOTE_ATTRIBUTION_RE = /^>*\s*On\b[\s\S]{0,300}?\bwrote:\s*$/im;

export function stripQuotedReply(markdown: string): string {
  const truncated = truncateAtAttributionLine(markdown);
  return trimTrailingQuoteBlock(truncated).trimEnd();
}

function truncateAtAttributionLine(markdown: string): string {
  const match = markdown.match(QUOTE_ATTRIBUTION_RE);
  return match?.index === undefined ? markdown : markdown.slice(0, match.index);
}

function trimTrailingQuoteBlock(markdown: string): string {
  const lines = markdown.split('\n');
  let end = lines.length;

  while (end > 0 && isBlankOrQuoteLine(lines[end - 1])) {
    end--;
  }

  return lines.slice(0, end).join('\n');
}

function isBlankOrQuoteLine(line: string): boolean {
  const trimmed = line.trim();
  return trimmed === '' || trimmed.startsWith('>');
}
