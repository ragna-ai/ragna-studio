const TAG_NAME_PATTERN = /^[a-z][a-z_]*$/;

/** Tags of the same name inside the text are escaped, so it can't end the block early. */
export function wrapUntrustedContent(tag: string, text: string): string {
  if (!TAG_NAME_PATTERN.test(tag)) {
    throw new Error(`Invalid tag name for untrusted content: ${tag}`);
  }
  const ownTag = new RegExp(`<(/?${tag}\\b)`, 'gi');
  return `<${tag}>\n${text.replaceAll(ownTag, '&lt;$1')}\n</${tag}>`;
}
