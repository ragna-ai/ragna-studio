// packages/testing/src/mail/vendors/mime.fixture.ts
//
// Reads the MIME message the Gmail adapter writes, so the fake can store it as a draft.
// Covers what nodemailer produces, not mail in general.
import type { VendorDraftAttachment } from './vendor-drafts.fixture';

export interface ParsedMimeDraft {
  subject: string;
  html: string;
  attachments: VendorDraftAttachment[];
}

interface MimePart {
  headers: Map<string, string>;
  body: string;
}

function splitPart(source: string): MimePart {
  const separator = source.indexOf('\r\n\r\n');
  const head = separator === -1 ? source : source.slice(0, separator);
  const headers = new Map<string, string>();
  for (const line of head.replace(/\r\n[ \t]+/g, ' ').split('\r\n')) {
    const colon = line.indexOf(':');
    if (colon === -1) continue;
    headers.set(line.slice(0, colon).toLowerCase(), line.slice(colon + 1).trim());
  }
  return { headers, body: separator === -1 ? '' : source.slice(separator + 4) };
}

function readParameter(value: string, name: string): string | null {
  const match = value.match(new RegExp(`(?:^|;)\\s*${name}=("(?:\\\\.|[^"])*"|[^;]*)`, 'i'));
  const raw = match?.[1]?.trim();
  if (raw === undefined) return null;
  return raw.startsWith('"') ? raw.slice(1, -1).replace(/\\(.)/g, '$1') : raw;
}

/** `=?UTF-8?B?...?=` and `=?UTF-8?Q?...?=`, as used for non-ASCII headers. */
function decodeEncodedWords(value: string): string {
  return value
    .replace(/\?=\s+=\?/g, '?==?')
    .replace(/=\?[^?]+\?([bq])\?([^?]*)\?=/gi, (_word, encoding: string, text: string) =>
      encoding.toLowerCase() === 'b'
        ? Buffer.from(text, 'base64').toString('utf-8')
        : decodeQuotedPrintable(text.replace(/_/g, ' ')).toString('utf-8'),
    );
}

function decodeQuotedPrintable(body: string): Buffer {
  const bytes = body
    .replace(/=\r\n/g, '')
    .replace(/=([0-9A-F]{2})/gi, (_match, hex: string) =>
      String.fromCharCode(Number.parseInt(hex, 16)),
    );
  return Buffer.from(bytes, 'latin1');
}

// The message is read as latin1, one character per byte, so unencoded parts keep their bytes.
function decodeBody(part: MimePart): Buffer {
  const encoding = part.headers.get('content-transfer-encoding')?.toLowerCase();
  if (encoding === 'base64') return Buffer.from(part.body, 'base64');
  if (encoding === 'quoted-printable') return decodeQuotedPrintable(part.body);
  return Buffer.from(part.body, 'latin1');
}

/** Also reads the RFC 2231 form (`filename*0*=utf-8''...`) used for long or non-ASCII names. */
function readFilename(disposition: string, contentType: string): string | null {
  const plain = readParameter(disposition, 'filename') ?? readParameter(contentType, 'name');
  if (plain !== null) return decodeEncodedWords(plain);

  const pieces = [...disposition.matchAll(/filename\*(?:\d+\*?)?=("[^"]*"|[^;]*)/gi)];
  if (pieces.length === 0) return null;
  const joined = pieces.map((piece) => piece[1]?.trim().replace(/^"|"$/g, '')).join('');
  return decodeURIComponent(joined.replace(/^[\w-]*'[\w-]*'/, ''));
}

function collectPart(source: string, draft: ParsedMimeDraft): void {
  const part = splitPart(source);
  const contentType = part.headers.get('content-type') ?? 'text/plain';
  const mimeType = contentType.split(';')[0]?.trim().toLowerCase() ?? 'text/plain';
  const boundary = readParameter(contentType, 'boundary');

  if (mimeType.startsWith('multipart/') && boundary) {
    const sections = `\r\n${part.body}`.split(`\r\n--${boundary}`);
    for (const section of sections.slice(1)) {
      if (section.startsWith('--')) break;
      collectPart(section.replace(/^[^\r\n]*\r\n/, ''), draft);
    }
    return;
  }

  const disposition = part.headers.get('content-disposition') ?? '';
  const filename = readFilename(disposition, contentType);
  if (filename === null) {
    if (mimeType === 'text/html') draft.html = decodeBody(part).toString('utf-8');
    return;
  }

  const contentId = part.headers.get('content-id')?.replace(/^<|>$/g, '');
  draft.attachments.push({
    filename,
    mimeType,
    content: decodeBody(part),
    ...(contentId ? { contentId } : {}),
    inline: disposition.toLowerCase().startsWith('inline'),
  });
}

export function parseMimeDraft(raw: Buffer): ParsedMimeDraft {
  const source = raw.toString('latin1');
  const subject = splitPart(source).headers.get('subject') ?? '';
  const draft: ParsedMimeDraft = {
    subject: decodeEncodedWords(subject),
    html: '',
    attachments: [],
  };
  collectPart(source, draft);
  return draft;
}
