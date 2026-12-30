// packages/testing/src/mail/vendors/graph.routes.ts
//
// Microsoft Graph v1.0 answers for the shared test mailbox. Payload shapes are trimmed copies
// of real /me/messages, /me/mailFolders and delta responses, ids and people replaced.
// GET /v1.0/me is answered by the OAuth profile fake in provider-http.mock.ts.
import { vendorEmpty, vendorJson, vendorRoute } from '../../vendor-http/vendor-route';
import type { VendorEndpoint, VendorRequest, VendorRoute } from '../../vendor-http/vendor-route';
import {
  MAILBOX_ATTACHMENT,
  MAILBOX_BOB,
  MAILBOX_FIRST_MESSAGE,
  MAILBOX_NEW_MESSAGE,
  MAILBOX_REPLY,
} from './mailbox.fixture';
import type { MailboxMessage, MailboxPerson } from './mailbox.fixture';
import { createVendorDraftStore, saveVendorAttachment } from './vendor-drafts.fixture';
import type {
  SavedVendorDraftAttachment,
  VendorDraft,
  VendorDraftAttachment,
} from './vendor-drafts.fixture';

const HOST = 'graph.microsoft.com';
const BASE = '/v1.0/me';
const GRAPH_URL = `https://${HOST}${BASE}`;

type GraphFolderName = 'inbox' | 'sentitems' | 'deleteditems' | 'junkemail' | 'drafts' | 'archive';

const FOLDER_IDS: Record<GraphFolderName, string> = {
  inbox: 'AAMkAGI2THVSAAA-inbox-AAAAAAEMAAA=',
  sentitems: 'AAMkAGI2THVSAAA-sentitems-AAAAAAEJAAA=',
  deleteditems: 'AAMkAGI2THVSAAA-deleteditems-AAAAAAEKAAA=',
  junkemail: 'AAMkAGI2THVSAAA-junkemail-AAAAAAEiAAA=',
  drafts: 'AAMkAGI2THVSAAA-drafts-AAAAAAEPAAA=',
  archive: 'AAMkAGI2THVSAAA-archive-AAAAAAFdAAA=',
};

export const GRAPH_MAILBOX = {
  /** The address the OAuth profile fake reports for a Microsoft account. */
  emailAddress: 'user@microsoft.test',
  conversationId: 'AAQkAGI2THVSAAAQAKfakeConversationQ3report=',
  firstMessageId: 'AAMkAGI2THVSAAABGAAAAAAfakeFirstMessage001AAA=',
  replyMessageId: 'AAMkAGI2THVSAAABGAAAAAAfakeReplyMessage002AAA=',
  newMessageId: 'AAMkAGI2THVSAAABGAAAAAAfakeNewMessage003AAA=',
  draftId: 'AAMkAGI2THVSAAABGAAAAAAfakeDraftMessage004AAA=',
  attachmentId: 'AAMkAGI2THVSAAABEgAQAfakeAttachmentQ3report=',
  folderIds: FOLDER_IDS,
  initialDeltaToken: 'fakeDeltaTokenInitial',
  nextDeltaToken: 'fakeDeltaTokenNext',
} as const;

export const GRAPH_ENDPOINTS = {
  folder: { method: 'GET', host: HOST, path: new RegExp(`^${BASE}/mailFolders/([^/]+)$`) },
  folderMessages: {
    method: 'GET',
    host: HOST,
    path: new RegExp(`^${BASE}/mailFolders/([^/]+)/messages$`),
  },
  folderDelta: {
    method: 'GET',
    host: HOST,
    path: new RegExp(`^${BASE}/mailFolders/([^/]+)/messages/delta$`),
  },
  messages: { method: 'GET', host: HOST, path: new RegExp(`^${BASE}/messages$`) },
  message: { method: 'GET', host: HOST, path: new RegExp(`^${BASE}/messages/([^/]+)$`) },
  attachments: {
    method: 'GET',
    host: HOST,
    path: new RegExp(`^${BASE}/messages/([^/]+)/attachments$`),
  },
  attachment: {
    method: 'GET',
    host: HOST,
    path: new RegExp(`^${BASE}/messages/([^/]+)/attachments/([^/]+)$`),
  },
  patchMessage: { method: 'PATCH', host: HOST, path: new RegExp(`^${BASE}/messages/([^/]+)$`) },
  createMessage: { method: 'POST', host: HOST, path: new RegExp(`^${BASE}/messages$`) },
  createReply: {
    method: 'POST',
    host: HOST,
    path: new RegExp(`^${BASE}/messages/([^/]+)/createReply$`),
  },
  send: { method: 'POST', host: HOST, path: new RegExp(`^${BASE}/messages/([^/]+)/send$`) },
  move: { method: 'POST', host: HOST, path: new RegExp(`^${BASE}/messages/([^/]+)/move$`) },
  deleteMessage: { method: 'DELETE', host: HOST, path: new RegExp(`^${BASE}/messages/([^/]+)$`) },
  addAttachment: {
    method: 'POST',
    host: HOST,
    path: new RegExp(`^${BASE}/messages/([^/]+)/attachments$`),
  },
  deleteAttachment: {
    method: 'DELETE',
    host: HOST,
    path: new RegExp(`^${BASE}/messages/([^/]+)/attachments/([^/]+)$`),
  },
  categories: { method: 'GET', host: HOST, path: new RegExp(`^${BASE}/outlook/masterCategories$`) },
  createUploadSession: {
    method: 'POST',
    host: HOST,
    path: new RegExp(`^${BASE}/messages/([^/]+)/attachments/createUploadSession$`),
  },
  uploadChunk: { method: 'PUT', host: HOST, path: /^\/fake-upload-session\/([^/]+)$/ },
} satisfies Record<string, VendorEndpoint>;

export const GRAPH_NOT_FOUND_BODY = {
  error: {
    code: 'ErrorItemNotFound',
    message: 'The specified object was not found in the store.',
    innerError: {
      date: '2026-10-02T10:00:00',
      'request-id': '7f3c0e2a-0000-4000-8000-000000000001',
      'client-request-id': '7f3c0e2a-0000-4000-8000-000000000002',
    },
  },
};

export const GRAPH_SYNC_STATE_NOT_FOUND_BODY = {
  error: {
    code: 'SyncStateNotFound',
    message: 'The sync state generation is not found.',
  },
};

interface GraphMessageFixture {
  id: string;
  folder: GraphFolderName;
  isRead: boolean;
  message: MailboxMessage;
  internetMessageId: string;
  inReplyTo: string | null;
  withAttachment: boolean;
}

const FIRST_INTERNET_MESSAGE_ID =
  '<AM9PR07MB1234fake-first@AM9PR07MB1234.eurprd07.prod.outlook.com>';

const GRAPH_MESSAGES: readonly GraphMessageFixture[] = [
  {
    id: GRAPH_MAILBOX.firstMessageId,
    folder: 'inbox',
    isRead: true,
    message: MAILBOX_FIRST_MESSAGE,
    internetMessageId: FIRST_INTERNET_MESSAGE_ID,
    inReplyTo: null,
    withAttachment: true,
  },
  {
    id: GRAPH_MAILBOX.replyMessageId,
    folder: 'sentitems',
    isRead: true,
    message: MAILBOX_REPLY,
    internetMessageId: '<AM9PR07MB1234fake-reply@AM9PR07MB1234.eurprd07.prod.outlook.com>',
    inReplyTo: FIRST_INTERNET_MESSAGE_ID,
    withAttachment: false,
  },
  {
    id: GRAPH_MAILBOX.newMessageId,
    folder: 'inbox',
    isRead: false,
    message: MAILBOX_NEW_MESSAGE,
    internetMessageId: '<AM9PR07MB1234fake-new@AM9PR07MB1234.eurprd07.prod.outlook.com>',
    inReplyTo: FIRST_INTERNET_MESSAGE_ID,
    withAttachment: false,
  },
];

/** Messages in the conversation before the next sync brings the new one. */
const CONVERSATION_MESSAGE_IDS: readonly string[] = [
  GRAPH_MAILBOX.firstMessageId,
  GRAPH_MAILBOX.replyMessageId,
];

interface GraphMessageOverrides {
  isRead?: boolean;
  flagStatus?: string;
  parentFolderId?: string;
}

function recipient(person: MailboxPerson) {
  return { emailAddress: { name: person.name, address: person.address } };
}

function messageResource(fixture: GraphMessageFixture, overrides: GraphMessageOverrides = {}) {
  const { message } = fixture;
  const sentAt = message.sentAt.toISOString().replace('.000Z', 'Z');
  const headers = [
    { name: 'Message-ID', value: fixture.internetMessageId },
    { name: 'Subject', value: message.subject },
  ];
  if (fixture.inReplyTo) {
    headers.push({ name: 'In-Reply-To', value: fixture.inReplyTo });
    headers.push({ name: 'References', value: fixture.inReplyTo });
  }

  return {
    '@odata.etag': 'W/"CQAAABYAAAAfakeEtag"',
    id: fixture.id,
    createdDateTime: sentAt,
    lastModifiedDateTime: sentAt,
    receivedDateTime: sentAt,
    sentDateTime: sentAt,
    hasAttachments: fixture.withAttachment,
    internetMessageId: fixture.internetMessageId,
    internetMessageHeaders: headers,
    subject: message.subject,
    bodyPreview: message.text,
    importance: 'normal',
    parentFolderId: overrides.parentFolderId ?? FOLDER_IDS[fixture.folder],
    conversationId: GRAPH_MAILBOX.conversationId,
    isRead: overrides.isRead ?? fixture.isRead,
    isDraft: false,
    body: {
      contentType: 'html',
      content: `<html><head><meta http-equiv="Content-Type" content="text/html; charset=utf-8"></head><body><div>${message.text}</div></body></html>`,
    },
    from: recipient(message.from),
    sender: recipient(message.from),
    toRecipients: message.to.map(recipient),
    ccRecipients: [],
    bccRecipients: [],
    categories: [],
    flag: { flagStatus: overrides.flagStatus ?? 'notFlagged' },
  };
}

export const graphDrafts = createVendorDraftStore();

/** Graph reports the size of the stored attachment resource, which is larger than the file. */
export const GRAPH_ATTACHMENT_SIZE_OVERHEAD = 120;

function draftResource(draftId: string) {
  const draft = graphDrafts.find(draftId);
  return {
    id: draftId,
    createdDateTime: '2026-10-02T10:00:00Z',
    lastModifiedDateTime: '2026-10-02T10:00:05Z',
    // As in Graph, inline attachments don't count.
    hasAttachments: draft?.attachments.some((attachment) => !attachment.inline) ?? false,
    subject: draft?.subject ?? 'Draft subject',
    bodyPreview: 'Draft body',
    conversationId: 'AAQkAGI2THVSAAAQAKfakeNewConversation=',
    isDraft: true,
    body: {
      contentType: 'html',
      content: draft?.html ?? '<html><body><p>Draft body</p></body></html>',
    },
    toRecipients: [recipient(MAILBOX_BOB)],
    ccRecipients: [],
    bccRecipients: [],
  };
}

function isDraftId(id: string): boolean {
  return id === GRAPH_MAILBOX.draftId || graphDrafts.find(id) !== undefined;
}

function findOrSeedDraft(draftId: string): VendorDraft {
  return graphDrafts.find(draftId) ?? graphDrafts.seed(draftId);
}

function createDraftResponse(): Response {
  const draftId = graphDrafts.freeId(GRAPH_MAILBOX.draftId);
  graphDrafts.seed(draftId);
  return vendorJson(draftResource(draftId), { status: 201 });
}

function findMessage(id: string | undefined): GraphMessageFixture | undefined {
  return GRAPH_MESSAGES.find((fixture) => fixture.id === id);
}

const FOLDER_NAMES: readonly GraphFolderName[] = [
  'inbox',
  'sentitems',
  'deleteditems',
  'junkemail',
  'drafts',
  'archive',
];

function findFolderName(idOrName: string | undefined): GraphFolderName | undefined {
  return FOLDER_NAMES.find((name) => name === idOrName || FOLDER_IDS[name] === idOrName);
}

function notFound(): Response {
  return vendorJson(GRAPH_NOT_FOUND_BODY, { status: 404 });
}

/** An absolute delta link the way Graph returns it in `@odata.deltaLink`. */
export function graphDeltaLink(folderId: string, token: string): string {
  return `${GRAPH_URL}/mailFolders/${folderId}/messages/delta?$deltatoken=${token}`;
}

function answerDelta(request: VendorRequest, match: RegExpMatchArray): Response {
  const folderId = match[1] ?? '';
  const token = request.url.searchParams.get('$deltatoken');
  const bringsNewMessage =
    token === GRAPH_MAILBOX.initialDeltaToken && folderId === FOLDER_IDS.inbox;

  if (token === 'latest' || token === null) {
    return vendorJson({
      value: [],
      '@odata.deltaLink': graphDeltaLink(folderId, GRAPH_MAILBOX.initialDeltaToken),
    });
  }

  const added = findMessage(GRAPH_MAILBOX.newMessageId);
  return vendorJson({
    value: bringsNewMessage && added ? [messageResource(added)] : [],
    '@odata.deltaLink': graphDeltaLink(
      folderId,
      bringsNewMessage ? GRAPH_MAILBOX.nextDeltaToken : (token ?? ''),
    ),
  });
}

function readConversationFilter(request: VendorRequest): string | null {
  const filter = request.url.searchParams.get('$filter');
  const match = filter?.match(/^conversationId eq '(.*)'$/);
  return match?.[1]?.replace(/''/g, "'") ?? null;
}

function answerMessages(request: VendorRequest): Response {
  if (request.url.searchParams.has('$search')) {
    return vendorJson({
      value: CONVERSATION_MESSAGE_IDS.map((id) => ({
        id,
        conversationId: GRAPH_MAILBOX.conversationId,
      })),
    });
  }

  if (readConversationFilter(request) !== GRAPH_MAILBOX.conversationId) {
    return vendorJson({ value: [] });
  }
  return vendorJson({
    value: GRAPH_MESSAGES.filter((fixture) => CONVERSATION_MESSAGE_IDS.includes(fixture.id)).map(
      (fixture) => messageResource(fixture),
    ),
  });
}

function answerFolderMessages(_request: VendorRequest, match: RegExpMatchArray): Response {
  if (findFolderName(match[1]) === 'drafts') {
    return vendorJson({ value: graphDrafts.ids().map(draftResource) });
  }
  if (findFolderName(match[1]) !== 'inbox') return vendorJson({ value: [] });
  return vendorJson({
    value: [{ id: GRAPH_MAILBOX.firstMessageId, conversationId: GRAPH_MAILBOX.conversationId }],
  });
}

function answerMessage(_request: VendorRequest, match: RegExpMatchArray): Response {
  const id = match[1] ?? '';
  if (isDraftId(id)) return vendorJson(draftResource(id));
  const fixture = findMessage(id);
  return fixture ? vendorJson(messageResource(fixture)) : notFound();
}

interface GraphMessagePatch {
  subject?: string;
  body?: { content?: string };
  isRead?: boolean;
  flag?: { flagStatus?: string };
}

function answerPatch(request: VendorRequest, match: RegExpMatchArray): Response {
  const id = match[1] ?? '';
  const patch: GraphMessagePatch = JSON.parse(request.body ?? '{}');
  if (isDraftId(id)) {
    const draft = findOrSeedDraft(id);
    draft.subject = patch.subject ?? draft.subject;
    draft.html = patch.body?.content ?? draft.html;
    return vendorJson(draftResource(id));
  }
  const fixture = findMessage(id);
  if (!fixture) return notFound();

  return vendorJson(
    messageResource(fixture, { isRead: patch.isRead, flagStatus: patch.flag?.flagStatus }),
  );
}

function answerMove(request: VendorRequest, match: RegExpMatchArray): Response {
  const fixture = findMessage(match[1]);
  if (!fixture) return notFound();

  const body: { destinationId?: string } = JSON.parse(request.body ?? '{}');
  return vendorJson(messageResource(fixture, { parentFolderId: body.destinationId }));
}

function attachmentMetadata() {
  return {
    '@odata.type': '#microsoft.graph.fileAttachment',
    id: GRAPH_MAILBOX.attachmentId,
    name: MAILBOX_ATTACHMENT.filename,
    contentType: MAILBOX_ATTACHMENT.mimeType,
    size: MAILBOX_ATTACHMENT.bytes.byteLength,
    isInline: false,
    contentId: null,
  };
}

const ATTACHMENT_TYPES = {
  file: '#microsoft.graph.fileAttachment',
  item: '#microsoft.graph.itemAttachment',
  reference: '#microsoft.graph.referenceAttachment',
} as const;

function draftAttachmentResource(attachment: SavedVendorDraftAttachment) {
  return {
    '@odata.type': ATTACHMENT_TYPES[attachment.kind ?? 'file'],
    id: attachment.id,
    name: attachment.filename,
    contentType: attachment.mimeType,
    size: attachment.content.byteLength + GRAPH_ATTACHMENT_SIZE_OVERHEAD,
    isInline: attachment.inline ?? false,
    contentId: attachment.contentId ?? null,
  };
}

function answerAttachmentList(_request: VendorRequest, match: RegExpMatchArray): Response {
  const draft = graphDrafts.find(match[1] ?? '');
  if (draft) {
    return vendorJson({ value: draft.attachments.map(draftAttachmentResource) });
  }
  return vendorJson({
    value: match[1] === GRAPH_MAILBOX.firstMessageId ? [attachmentMetadata()] : [],
  });
}

function answerAttachment(_request: VendorRequest, match: RegExpMatchArray): Response {
  const attachment = graphDrafts
    .find(match[1] ?? '')
    ?.attachments.find((candidate) => candidate.id === match[2]);
  if (attachment) {
    const resource = draftAttachmentResource(attachment);
    const isFile = (attachment.kind ?? 'file') === 'file';
    return vendorJson(
      isFile ? { ...resource, contentBytes: attachment.content.toString('base64') } : resource,
    );
  }
  if (match[1] !== GRAPH_MAILBOX.firstMessageId || match[2] !== GRAPH_MAILBOX.attachmentId) {
    return notFound();
  }
  return vendorJson({
    ...attachmentMetadata(),
    contentBytes: MAILBOX_ATTACHMENT.bytes.toString('base64'),
  });
}

function addDraftAttachment(
  draftId: string,
  attachment: VendorDraftAttachment,
): SavedVendorDraftAttachment {
  const saved = saveVendorAttachment(attachment);
  findOrSeedDraft(draftId).attachments.push(saved);
  return saved;
}

interface GraphAttachmentCreateBody {
  name: string;
  contentType: string;
  contentBytes: string;
  contentId?: string;
  isInline?: boolean;
}

function answerAddAttachment(request: VendorRequest, match: RegExpMatchArray): Response {
  const body: GraphAttachmentCreateBody = JSON.parse(request.body ?? '{}');
  const saved = addDraftAttachment(match[1] ?? '', {
    filename: body.name,
    mimeType: body.contentType,
    content: Buffer.from(body.contentBytes, 'base64'),
    contentId: body.contentId,
    inline: body.isInline,
  });
  return vendorJson(draftAttachmentResource(saved), { status: 201 });
}

function answerDeleteAttachment(_request: VendorRequest, match: RegExpMatchArray): Response {
  const draft = graphDrafts.find(match[1] ?? '');
  const index = draft?.attachments.findIndex((attachment) => attachment.id === match[2]) ?? -1;
  if (!draft || index === -1) return notFound();
  draft.attachments.splice(index, 1);
  return vendorEmpty(204);
}

interface GraphUploadSessionState {
  messageId: string;
  attachment: Omit<VendorDraftAttachment, 'content'>;
  chunks: Uint8Array[];
}

const uploadSessions = new Map<string, GraphUploadSessionState>();

interface GraphUploadSessionBody {
  AttachmentItem: { name: string; contentType: string; contentId?: string; isInline?: boolean };
}

function answerCreateUploadSession(request: VendorRequest, match: RegExpMatchArray): Response {
  const { AttachmentItem: item }: GraphUploadSessionBody = JSON.parse(request.body ?? '{}');
  const sessionId = String(uploadSessions.size + 1);
  uploadSessions.set(sessionId, {
    messageId: match[1] ?? '',
    attachment: {
      filename: item.name,
      mimeType: item.contentType,
      contentId: item.contentId,
      inline: item.isInline,
    },
    chunks: [],
  });
  return vendorJson({
    uploadUrl: `https://${HOST}/fake-upload-session/${sessionId}`,
    expirationDateTime: '2026-10-02T16:00:00Z',
    nextExpectedRanges: ['0-'],
  });
}

/** Answers each chunk with the next expected range; the last one completes with a Location. */
function answerUploadChunk(request: VendorRequest, match: RegExpMatchArray): Response {
  const session = uploadSessions.get(match[1] ?? '');
  if (!session) return notFound();
  if (request.bytes) session.chunks.push(request.bytes);

  const range = request.headers.get('Content-Range')?.match(/^bytes (\d+)-(\d+)\/(\d+)$/);
  const end = Number(range?.[2]);
  const total = Number(range?.[3]);
  if (end + 1 < total) {
    return vendorJson({
      expirationDateTime: '2026-10-02T16:00:00Z',
      nextExpectedRanges: [`${end + 1}-`],
    });
  }

  const content = Buffer.concat(session.chunks);
  const saved = addDraftAttachment(session.messageId, {
    filename: session.attachment.filename,
    mimeType: session.attachment.mimeType,
    contentId: session.attachment.contentId,
    inline: session.attachment.inline,
    content,
  });
  return vendorEmpty(201, {
    Location: `https://outlook.office.com/api/v2.0/Users('fake-user')/Messages('${session.messageId}')/Attachments('${saved.id}')`,
  });
}

export const GRAPH_MAILBOX_ROUTES: readonly VendorRoute[] = [
  vendorRoute(GRAPH_ENDPOINTS.folder, (_request, match) => {
    const name = findFolderName(match[1]);
    return name ? vendorJson({ id: FOLDER_IDS[name] }) : notFound();
  }),
  vendorRoute(GRAPH_ENDPOINTS.folderDelta, answerDelta),
  vendorRoute(GRAPH_ENDPOINTS.folderMessages, answerFolderMessages),
  vendorRoute(GRAPH_ENDPOINTS.messages, answerMessages),
  vendorRoute(GRAPH_ENDPOINTS.message, answerMessage),
  vendorRoute(GRAPH_ENDPOINTS.attachments, answerAttachmentList),
  vendorRoute(GRAPH_ENDPOINTS.attachment, answerAttachment),
  vendorRoute(GRAPH_ENDPOINTS.patchMessage, answerPatch),
  vendorRoute(GRAPH_ENDPOINTS.createMessage, createDraftResponse),
  vendorRoute(GRAPH_ENDPOINTS.createReply, createDraftResponse),
  vendorRoute(GRAPH_ENDPOINTS.send, (_request, match) => {
    graphDrafts.delete(match[1] ?? '');
    return vendorEmpty(202);
  }),
  vendorRoute(GRAPH_ENDPOINTS.move, answerMove),
  vendorRoute(GRAPH_ENDPOINTS.deleteMessage, (_request, match) => {
    graphDrafts.delete(match[1] ?? '');
    return vendorEmpty(204);
  }),
  vendorRoute(GRAPH_ENDPOINTS.addAttachment, answerAddAttachment),
  vendorRoute(GRAPH_ENDPOINTS.deleteAttachment, answerDeleteAttachment),
  vendorRoute(GRAPH_ENDPOINTS.createUploadSession, answerCreateUploadSession),
  vendorRoute(GRAPH_ENDPOINTS.uploadChunk, answerUploadChunk),
  vendorRoute(GRAPH_ENDPOINTS.categories, () =>
    vendorJson({
      value: [
        { id: '9b6e4f9c-0000-4000-8000-00000000c001', displayName: 'Finance', color: 'preset0' },
      ],
    }),
  ),
];
