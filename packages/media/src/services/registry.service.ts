// SECURITY: kinds are sniffed from content, never from the client's mime type or filename alone.

import { formatFromExtension, type Format } from '@firecrawl/anydoc';
import { MIME_TYPE_BY_MEDIA_KIND, type MediaKind, type SniffedMedia } from '../types';

// `Format` is a const enum, which `verbatimModuleSyntax` forbids accessing by member.
function anydocFormatForExtension(extension: string): Format {
  const format = formatFromExtension(extension);

  if (format === null) {
    throw new Error(`anydoc has no Format for extension "${extension}"`);
  }

  return format;
}

interface MediaKindDefinition {
  kind: MediaKind;
  mimeType: string;
  extensions: readonly string[];
  extractable: boolean;
  /** Null for images and txt/md, which skip anydoc. */
  anydocFormat: Format | null;
  matches: (buffer: Buffer, lowerFilename: string) => boolean;
}

function hasExtension(lowerFilename: string, extensions: readonly string[]): boolean {
  return extensions.some((extension) => lowerFilename.endsWith(extension));
}

function hasPdfMagicBytes(buffer: Buffer): boolean {
  return buffer.subarray(0, 4).toString('latin1') === '%PDF';
}

// Four bytes, so text starting with "PK" doesn't sniff as Office.
function hasZipMagicBytes(buffer: Buffer): boolean {
  return buffer.subarray(0, 4).toString('latin1') === 'PK\x03\x04';
}

function isValidUtf8(buffer: Buffer): boolean {
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    return true;
  } catch {
    return false;
  }
}

function hasPngMagicBytes(buffer: Buffer): boolean {
  return buffer.subarray(0, 8).toString('latin1') === '\x89PNG\r\n\x1a\n';
}

function hasJpegMagicBytes(buffer: Buffer): boolean {
  return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
}

function hasWebpMagicBytes(buffer: Buffer): boolean {
  return (
    buffer.subarray(0, 4).toString('latin1') === 'RIFF' &&
    buffer.subarray(8, 12).toString('latin1') === 'WEBP'
  );
}

// Office containers share the ZIP magic, so only the extension separates them.
function zipFamilyMatcher(
  extensions: readonly string[],
): (buffer: Buffer, lowerFilename: string) => boolean {
  return (buffer, lowerFilename) =>
    hasZipMagicBytes(buffer) && hasExtension(lowerFilename, extensions);
}

// No magic bytes, so check the extension before the costly UTF-8 decode.
function utf8FamilyMatcher(
  extensions: readonly string[],
): (buffer: Buffer, lowerFilename: string) => boolean {
  return (buffer, lowerFilename) => hasExtension(lowerFilename, extensions) && isValidUtf8(buffer);
}

// Key order is sniffing priority: content signatures come first, so content beats filename.
const REGISTRY: Record<MediaKind, MediaKindDefinition> = {
  png: {
    kind: 'png',
    mimeType: MIME_TYPE_BY_MEDIA_KIND.png,
    extensions: ['.png'],
    extractable: false,
    anydocFormat: null,
    matches: (buffer) => hasPngMagicBytes(buffer),
  },
  jpeg: {
    kind: 'jpeg',
    mimeType: MIME_TYPE_BY_MEDIA_KIND.jpeg,
    extensions: ['.jpg', '.jpeg'],
    extractable: false,
    anydocFormat: null,
    matches: (buffer) => hasJpegMagicBytes(buffer),
  },
  webp: {
    kind: 'webp',
    mimeType: MIME_TYPE_BY_MEDIA_KIND.webp,
    extensions: ['.webp'],
    extractable: false,
    anydocFormat: null,
    matches: (buffer) => hasWebpMagicBytes(buffer),
  },
  pdf: {
    kind: 'pdf',
    mimeType: MIME_TYPE_BY_MEDIA_KIND.pdf,
    extensions: ['.pdf'],
    extractable: true,
    anydocFormat: anydocFormatForExtension('pdf'),
    matches: (buffer) => hasPdfMagicBytes(buffer),
  },
  docx: {
    kind: 'docx',
    mimeType: MIME_TYPE_BY_MEDIA_KIND.docx,
    extensions: ['.docx'],
    extractable: true,
    anydocFormat: anydocFormatForExtension('docx'),
    matches: zipFamilyMatcher(['.docx']),
  },
  pptx: {
    kind: 'pptx',
    mimeType: MIME_TYPE_BY_MEDIA_KIND.pptx,
    extensions: ['.pptx'],
    extractable: true,
    anydocFormat: anydocFormatForExtension('pptx'),
    matches: zipFamilyMatcher(['.pptx']),
  },
  xlsx: {
    kind: 'xlsx',
    mimeType: MIME_TYPE_BY_MEDIA_KIND.xlsx,
    extensions: ['.xlsx'],
    extractable: true,
    anydocFormat: anydocFormatForExtension('xlsx'),
    matches: zipFamilyMatcher(['.xlsx']),
  },
  csv: {
    kind: 'csv',
    mimeType: MIME_TYPE_BY_MEDIA_KIND.csv,
    extensions: ['.csv'],
    extractable: true,
    // csv has no content signature, so name the format explicitly.
    anydocFormat: anydocFormatForExtension('csv'),
    matches: utf8FamilyMatcher(['.csv']),
  },
  txt: {
    kind: 'txt',
    mimeType: MIME_TYPE_BY_MEDIA_KIND.txt,
    extensions: ['.txt'],
    extractable: true,
    anydocFormat: null,
    matches: utf8FamilyMatcher(['.txt']),
  },
  md: {
    kind: 'md',
    mimeType: MIME_TYPE_BY_MEDIA_KIND.md,
    extensions: ['.md'],
    extractable: true,
    anydocFormat: null,
    matches: utf8FamilyMatcher(['.md']),
  },
};

export function getMediaKindDefinition(kind: MediaKind): MediaKindDefinition {
  return REGISTRY[kind];
}

export function isExtractableKind(kind: MediaKind): boolean {
  return REGISTRY[kind].extractable;
}

const MEDIA_KIND_BY_MIME_TYPE = new Map<string, MediaKind>(
  Object.entries(MIME_TYPE_BY_MEDIA_KIND).map(([kind, mimeType]) => [mimeType, kind as MediaKind]),
);

/** Null for a mime type the platform doesn't store. */
export function getMediaKindByMimeType(mimeType: string): MediaKind | null {
  return MEDIA_KIND_BY_MIME_TYPE.get(mimeType) ?? null;
}

/** Matching follows registry order; `accept` only filters. */
export function sniffMediaKind(
  buffer: Buffer,
  filename: string,
  { accept }: { accept: readonly MediaKind[] },
): SniffedMedia | null {
  const lowerFilename = filename.toLowerCase();
  const acceptedKinds = new Set(accept);

  for (const definition of Object.values(REGISTRY)) {
    if (!acceptedKinds.has(definition.kind)) {
      continue;
    }
    if (definition.matches(buffer, lowerFilename)) {
      return { kind: definition.kind, mimeType: definition.mimeType };
    }
  }

  return null;
}
