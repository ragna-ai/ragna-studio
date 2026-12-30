import type {
  MailAttachmentMeta,
  MailBody,
  MailDraft,
  MailDraftSummary,
  MailFolder,
  MailMessage,
  MailMessageMetadata,
} from '../mail-provider';
import { parseAddressList } from './gmail.address';
import type {
  GmailDraftResource,
  GmailHeader,
  GmailMessagePart,
  GmailMessageResource,
} from './gmail.types';

const LABEL_UNREAD = 'UNREAD';
const LABEL_STARRED = 'STARRED';
const LABEL_DRAFT = 'DRAFT';
const LABEL_TRASH = 'TRASH';
const LABEL_SPAM = 'SPAM';
const LABEL_INBOX = 'INBOX';
const LABEL_SENT = 'SENT';
const LABEL_CHAT = 'CHAT';

/** First match wins. */
export function toMailFolder(labelIds: string[]): MailFolder {
  if (labelIds.includes(LABEL_DRAFT)) return 'draft';
  if (labelIds.includes(LABEL_TRASH)) return 'trash';
  if (labelIds.includes(LABEL_SPAM)) return 'spam';
  if (labelIds.includes(LABEL_INBOX)) return 'inbox';
  if (labelIds.includes(LABEL_SENT)) return 'sent';
  return 'archive';
}

/** Google Chat messages show up in the Gmail API but aren't mail. */
export function hasChatLabel(labelIds: string[]): boolean {
  return labelIds.includes(LABEL_CHAT);
}

export function getHeaderValue(headers: GmailHeader[] | undefined, name: string): string | null {
  const header = headers?.find((candidate) => candidate.name.toLowerCase() === name.toLowerCase());
  return header?.value ?? null;
}

export function toMailMessageMetadata(raw: GmailMessageResource): MailMessageMetadata {
  const headers = raw.payload?.headers;
  const labelIds = raw.labelIds ?? [];
  const [from] = parseAddressList(getHeaderValue(headers, 'From'));

  return {
    id: raw.id,
    threadId: raw.threadId,
    from: from ?? null,
    to: parseAddressList(getHeaderValue(headers, 'To')),
    cc: parseAddressList(getHeaderValue(headers, 'Cc')),
    bcc: parseAddressList(getHeaderValue(headers, 'Bcc')),
    subject: getHeaderValue(headers, 'Subject'),
    snippet: raw.snippet ?? '',
    date: new Date(Number(raw.internalDate)),
    labelIds,
    folder: toMailFolder(labelIds),
    unread: labelIds.includes(LABEL_UNREAD),
    starred: labelIds.includes(LABEL_STARRED),
  };
}

export function toMailMessage(raw: GmailMessageResource): MailMessage {
  const metadata = toMailMessageMetadata(raw);
  const headers = raw.payload?.headers;

  return {
    ...metadata,
    body: raw.payload
      ? parseGmailPayload(raw.payload)
      : { text: null, html: null, attachments: [] },
    messageIdHeader: getHeaderValue(headers, 'Message-ID'),
    inReplyTo: getHeaderValue(headers, 'In-Reply-To'),
    references: parseReferencesHeader(getHeaderValue(headers, 'References')),
  };
}

function parseReferencesHeader(value: string | null): string[] {
  return value ? value.split(/\s+/).filter(Boolean) : [];
}

export function toMailDraftSummary(raw: GmailDraftResource): MailDraftSummary {
  const metadata = toMailMessageMetadata(raw.message);

  return {
    id: raw.id,
    threadId: metadata.threadId,
    to: metadata.to,
    cc: metadata.cc,
    bcc: metadata.bcc,
    subject: metadata.subject,
    snippet: metadata.snippet,
    date: metadata.date,
  };
}

export function toMailDraft(raw: GmailDraftResource): MailDraft {
  const summary = toMailDraftSummary(raw);

  return {
    ...summary,
    body: raw.message.payload
      ? parseGmailDraftPayload(raw.message.payload)
      : { text: null, html: null, attachments: [] },
  };
}

function parseGmailDraftPayload(payload: GmailMessagePart): MailBody {
  const body: MailBody = { text: null, html: null, attachments: [] };
  walkPart(payload, body, isDraftAttachmentPart);
  return body;
}

type IsAttachmentPart = (part: GmailMessagePart) => boolean;

export function parseGmailPayload(payload: GmailMessagePart): MailBody {
  const body: MailBody = { text: null, html: null, attachments: [] };
  walkPart(payload, body, isNamedPart);
  return body;
}

/** Everything a draft would lose if not carried into its next version. */
export function listDraftAttachmentParts(payload: GmailMessagePart): GmailMessagePart[] {
  if (isDraftAttachmentPart(payload)) return [payload];
  return (payload.parts ?? []).flatMap(listDraftAttachmentParts);
}

function walkPart(part: GmailMessagePart, body: MailBody, isAttachment: IsAttachmentPart): void {
  if (isAttachment(part)) {
    body.attachments.push(toAttachmentMeta(part));
    return;
  }

  if (part.mimeType === 'text/plain' && part.body?.data) {
    body.text = (body.text ?? '') + decodeBase64Url(part.body.data);
    return;
  }

  if (part.mimeType === 'text/html' && part.body?.data) {
    body.html = (body.html ?? '') + decodeBase64Url(part.body.data);
    return;
  }

  for (const child of part.parts ?? []) {
    walkPart(child, body, isAttachment);
  }
}

// A filename is how Gmail marks an attachment, inline or not.
function isNamedPart(part: GmailMessagePart): boolean {
  return Boolean(part.filename);
}

function isDraftAttachmentPart(part: GmailMessagePart): boolean {
  if (isNamedPart(part)) return true;
  if (part.mimeType.startsWith('multipart/')) return false;
  if (part.mimeType !== 'text/plain' && part.mimeType !== 'text/html') return true;
  const disposition = getHeaderValue(part.headers, 'Content-Disposition');
  return disposition?.toLowerCase().startsWith('attachment') ?? false;
}

/** Only drafts list parts without a name. */
function fallbackFilename(mimeType: string): string {
  if (mimeType === 'message/rfc822') return 'attached-message.eml';
  const [type, subtype] = mimeType.split('/');
  return type === 'image' ? `inline-image.${subtype}` : 'attachment';
}

export function toAttachmentMeta(part: GmailMessagePart): MailAttachmentMeta {
  const disposition = getHeaderValue(part.headers, 'Content-Disposition');
  const contentId = normalizeContentId(getHeaderValue(part.headers, 'Content-ID'));
  const inline = disposition ? disposition.toLowerCase().startsWith('inline') : Boolean(contentId);

  return {
    partId: part.partId ?? '',
    attachmentId: part.body?.attachmentId ?? '',
    filename: part.filename || fallbackFilename(part.mimeType),
    mimeType: part.mimeType,
    size: part.body?.size ?? 0,
    ...(contentId ? { contentId } : {}),
    inline,
  };
}

function normalizeContentId(value: string | null): string | null {
  return value ? value.replace(/^<|>$/g, '') : null;
}

function decodeBase64Url(data: string): string {
  return Buffer.from(data, 'base64url').toString('utf-8');
}
