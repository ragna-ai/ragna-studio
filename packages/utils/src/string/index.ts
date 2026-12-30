export function truncate(str: string, length: number) {
  return str.length > length ? `${str.slice(0, length)}...` : str;
}

export function trimToNonEmptyString(value: unknown): string | undefined {
  if (typeof value !== 'string') return;

  const trimmedValue = value.trim();
  return trimmedValue.length > 0 ? trimmedValue : undefined;
}

export function removeExcessiveWhitespace(str: string) {
  return (
    str
      // Invisible characters are listed one by one to avoid combining character issues.
      .replace(/\u200B|\u200C|\u200D|\u200E|\u200F|\uFEFF|\u3164|\u00AD|\u034F/g, ' ')
      .replace(/\r\n|\r/g, '\n')
      // Collapse spaces first, or the patterns below backtrack quadratically on long runs.
      .replace(/[^\S\n]+/g, ' ')
      .replace(/ ?\n ?/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
  );
}

export function pluralize(count: number, singular: string, plural = `${singular}s`) {
  return count === 1 ? singular : plural;
}

export function formatBulletList(list: string[]) {
  return list.map((item) => `- ${item}`).join('\n');
}

export function convertNewlinesToBr(text: string): string {
  return text.replace(/\r\n/g, '\n').replace(/\n/g, '<br>');
}
