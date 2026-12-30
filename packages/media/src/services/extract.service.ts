// The only place that may import `@firecrawl/anydoc`.

import { toMarkdownBytes } from '@firecrawl/anydoc';
import type { MediaKind } from '../types';
import { getMediaKindDefinition } from './registry.service';

/** The format is named explicitly since csv can't be auto-detected. Output is uncapped. */
export async function extractText({
  buffer,
  kind,
}: {
  buffer: Buffer;
  kind: MediaKind;
}): Promise<string> {
  const definition = getMediaKindDefinition(kind);

  if (!definition.extractable) {
    throw new Error(`Media kind "${kind}" is not extractable`);
  }

  if (definition.anydocFormat === null) {
    return buffer.toString('utf-8');
  }

  return toMarkdownBytes(buffer, definition.anydocFormat);
}
