import type { Page, Route } from '@playwright/test';
import type { MailAttachmentMeta } from '@repo/mail/provider';
import type {
  CreateEmailCategoryRequest,
  CreateEmailDraftRequest,
  EmailAccount,
  EmailAutoDraftSender,
  EmailCategory,
  EmailDraft,
  EmailDraftAttachment,
  EmailDraftListResponse,
  EmailDraftOrigin,
  EmailDraftResponse,
  EmailThreadDetailResponse,
  EmailThreadSummary,
  TriggerEmailDraftRequest,
  UpdateEmailAccountSettingsRequest,
  UpdateEmailCategoryRequest,
  UpdateEmailDraftRequest,
} from '../../app/features/email/types';

const API_URL = 'http://localhost:3110';
const WEB_URL = 'http://localhost:3100';
const CORS_HEADERS = {
  'access-control-allow-origin': WEB_URL,
  'access-control-allow-credentials': 'true',
};
const NOW = '2026-01-01T12:00:00.000Z';
const OWN_EMAIL = 'me@example.com';

/** One thread with its reply draft. */
export interface StubThread {
  threadId: string;
  draftId: string;
  subject: string;
  draftSubject: string;
  recipient: string;
  body: string;
}

export interface DraftPatch {
  draftId: string;
  body: UpdateEmailDraftRequest;
}

export interface CategoryRequest {
  method: string;
  categoryId?: string;
  body?: CreateEmailCategoryRequest | UpdateEmailCategoryRequest;
}

/** What a finished background sync changed. */
export interface StubSyncResult {
  syncState?: EmailAccount['syncState'];
  threads?: EmailThreadSummary[];
  details?: EmailThreadDetailResponse[];
}

export interface StubMailbox {
  /** Later reads report a sync that ended just now. Only a sync without an error moves the sync time. */
  finishSync: (result: StubSyncResult) => void;
  /** Rejects every read of an opened conversation from now on. */
  failThreadLoads: () => void;
  /** Every request that changes a category. Later reads report the change. */
  categoryRequests: CategoryRequest[];
  /** Rejects the next category change. */
  failNextCategorySave: () => void;
  /** Holds the next category change until the returned function is called. */
  holdNextCategorySave: () => () => void;
  /** Rejects every category read until the returned function is called. */
  failCategoryLoads: () => () => void;
  patches: DraftPatch[];
  /** Replaces the attachments of the draft in the mailbox. The next save reports them. */
  changeAttachments: (
    draftId: string,
    attachments: EmailDraftAttachment[],
  ) => void;
  /** Holds the next draft save until the returned function is called. */
  holdNextSave: () => () => void;
  /** Holds the next discard until the returned function is called. */
  holdNextDiscard: () => () => void;
  failNextDiscard: () => void;
  /** Rejects the next draft save with an error that is never retried. */
  failNextSave: () => void;
  /** Later reads report the draft as being written again, which closes its composer. */
  markGenerating: (draftId: string) => void;
  /** The thread ids of every bulk trash request. */
  bulkTrashed: string[][];
  /** The body of every request to have an agent draft a reply. */
  triggeredDrafts: TriggerEmailDraftRequest[];
  /** One entry per request to disconnect the mailbox. Later reads report no mailbox. */
  disconnectRequests: string[];
  /** Holds the next account read until the returned function is called. */
  holdNextAccount: () => () => void;
  /** The body of every account settings change. Later reads report it. */
  settingsPatches: UpdateEmailAccountSettingsRequest[];
  /** The address of every request to add an auto-draft sender. */
  addedSenders: string[];
}

const CREATED_DRAFT_ID = '01900000-0000-7000-8000-0000000000c1';

export const ALPHA: StubThread = {
  threadId: '01900000-0000-7000-8000-00000000000a',
  draftId: '01900000-0000-7000-8000-0000000000a1',
  subject: 'Thread Alpha',
  draftSubject: 'Re: Alpha',
  recipient: 'alpha@example.com',
  body: 'Alpha body',
};

export const BRAVO: StubThread = {
  threadId: '01900000-0000-7000-8000-00000000000b',
  draftId: '01900000-0000-7000-8000-0000000000b1',
  subject: 'Thread Bravo',
  draftSubject: 'Re: Bravo',
  recipient: 'bravo@example.com',
  body: 'Bravo body',
};

export interface StubMailboxOverrides {
  /** Who wrote the two seeded drafts. */
  draftOrigin?: EmailDraftOrigin;
  /** Replaces the rows of the thread list. */
  threads?: EmailThreadSummary[];
  /** Splits the thread list into pages of this size. All rows come at once without it. */
  threadsPerPage?: number;
  /** What a search finds, matched against the subject. */
  searchResults?: EmailThreadSummary[];
  /** Replaces the seeded drafts. */
  drafts?: EmailDraft[];
  /** Replaces the opened conversation of these threads. */
  details?: EmailThreadDetailResponse[];
  defaultAgentId?: string;
  /** The attachments every message reports. */
  attachments?: MailAttachmentMeta[];
  /** Changes the state of the connected account. */
  account?: Partial<
    Pick<EmailAccount, 'integrationId' | 'syncState' | 'lastSyncedAt'>
  >;
  /** No mailbox is connected yet. */
  disconnected?: boolean;
  categories?: EmailCategory[];
  /** The addresses already on the auto-draft list. */
  senders?: string[];
}

export function toDraft(
  thread: StubThread,
  origin: EmailDraftOrigin = 'user',
): EmailDraft {
  return {
    id: thread.draftId,
    accountId: 'stub-account',
    origin,
    kind: 'reply',
    threadId: thread.threadId,
    replyToMessageId: `${thread.threadId}-message`,
    agentId: null,
    to: [{ email: thread.recipient, name: null }],
    cc: [],
    bcc: [],
    subject: thread.draftSubject,
    content: `<p>${thread.body}</p>`,
    text: thread.body,
    quotedHtml: null,
    quotedText: null,
    attachments: [],
    status: 'ready',
    providerDraftId: null,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

export function toSummary(thread: StubThread): EmailThreadSummary {
  return {
    id: thread.threadId,
    subject: thread.subject,
    snippet: thread.subject,
    lastMessageAt: NOW,
    participants: [{ email: thread.recipient, name: null }],
    labelIds: [],
    categoryId: null,
    isUnread: false,
    isStarred: false,
    messageCount: 1,
  };
}

function toSender(senderEmail: string): EmailAutoDraftSender {
  return {
    id: senderEmail,
    accountId: 'stub-account',
    senderEmail,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

export function toDetail(thread: StubThread): EmailThreadDetailResponse {
  return {
    thread: toSummary(thread),
    messages: [
      {
        id: `${thread.threadId}-message`,
        from: { email: thread.recipient, name: null },
        to: [],
        cc: [],
        subject: thread.subject,
        snippet: thread.subject,
        sentAt: NOW,
        isUnread: false,
        isStarred: false,
        labelIds: [],
        categoryId: null,
        needsReply: false,
        body: { text: thread.subject, html: `<p>${thread.subject}</p>` },
      },
    ],
  };
}

function reply(route: Route, json: object) {
  return route.fulfill({ json, headers: CORS_HEADERS });
}

function problem(route: Route, status: number, title: string) {
  return route.fulfill({
    status,
    contentType: 'application/problem+json',
    body: JSON.stringify({ type: 'about:blank', title }),
    headers: CORS_HEADERS,
  });
}

/** Records every connect request and keeps the browser on the page instead of leaving for the provider. */
export async function stubConnect(page: Page): Promise<unknown[]> {
  const oauthUrl = 'https://oauth.example.com/authorize';
  const requests: unknown[] = [];
  await page.route(`${API_URL}/integration/connect`, (route) => {
    requests.push(route.request().postDataJSON());
    return reply(route, { url: oauthUrl });
  });
  // A 204 answers a navigation without leaving the current page.
  await page.route(oauthUrl, (route) => route.fulfill({ status: 204 }));
  return requests;
}

/** Answers every `/email/*` request from memory, so no mail account is needed. A PATCH changes later reads. */
export async function stubMailbox(
  page: Page,
  overrides: StubMailboxOverrides = {},
): Promise<StubMailbox> {
  const threads = [ALPHA, BRAVO];
  const seededDrafts =
    overrides.drafts ??
    threads.map((thread) => toDraft(thread, overrides.draftOrigin));
  const drafts = new Map(seededDrafts.map((draft) => [draft.id, draft]));
  let summaries = overrides.threads ?? threads.map(toSummary);
  const bulkTrashed: string[][] = [];
  const patches: DraftPatch[] = [];
  const triggeredDrafts: TriggerEmailDraftRequest[] = [];
  let saveGate: Promise<void> | null = null;
  let discardGate: Promise<void> | null = null;
  let discardFails = false;
  let saveFails = false;
  let accountGate: Promise<void> | null = null;
  let disconnected = overrides.disconnected ?? false;
  const disconnectRequests: string[] = [];
  let defaultAgentId = overrides.defaultAgentId ?? null;
  const settingsPatches: UpdateEmailAccountSettingsRequest[] = [];
  let senders = (overrides.senders ?? []).map(toSender);
  const addedSenders: string[] = [];
  let categories = overrides.categories ?? [];
  const categoryRequests: CategoryRequest[] = [];
  let categorySaveFails = false;
  let categorySaveGate: Promise<void> | null = null;
  let categoryLoadFails = false;
  let account = overrides.account ?? {};
  let details = overrides.details ?? [];
  let syncCount = 0;
  let threadLoadsFail = false;

  function finishSync(result: StubSyncResult) {
    const syncState = result.syncState ?? 'idle';
    account = { ...account, syncState };
    if (syncState === 'idle') {
      syncCount += 1;
      const lastSyncedAt = new Date(Date.parse(NOW) + syncCount * 1000);
      account = { ...account, lastSyncedAt: lastSyncedAt.toISOString() };
    }
    summaries = result.threads ?? summaries;
    details = result.details ?? details;
  }

  function failThreadLoads() {
    threadLoadsFail = true;
  }

  function createGate() {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    return { gate, release };
  }

  function holdNextSave() {
    const { gate, release } = createGate();
    saveGate = gate;
    return release;
  }

  function holdNextDiscard() {
    const { gate, release } = createGate();
    discardGate = gate;
    return release;
  }

  function holdNextAccount() {
    const { gate, release } = createGate();
    accountGate = gate;
    return release;
  }

  async function readAccount(route: Route) {
    const held = accountGate;
    accountGate = null;
    await held;
    if (disconnected) {
      return reply(route, { connected: false, account: null });
    }
    return reply(route, {
      connected: true,
      account: {
        id: 'stub-account',
        email: OWN_EMAIL,
        integrationId: 'gmail',
        defaultAgentId,
        syncState: 'idle',
        lastSyncedAt: NOW,
        ...account,
      },
    });
  }

  function disconnect(route: Route) {
    disconnectRequests.push(route.request().url());
    disconnected = true;
    return route.fulfill({ status: 204, headers: CORS_HEADERS });
  }

  function saveSettings(route: Route) {
    const body: UpdateEmailAccountSettingsRequest = route
      .request()
      .postDataJSON();
    settingsPatches.push(body);
    defaultAgentId = body.defaultAgentId ?? null;
    return readAccount(route);
  }

  function addSender(route: Route) {
    const { senderEmail }: { senderEmail: string } = route
      .request()
      .postDataJSON();
    addedSenders.push(senderEmail);
    const sender = toSender(senderEmail);
    senders = senders.concat(sender);
    return reply(route, { sender });
  }

  function removeSender(route: Route, senderId: string) {
    senders = senders.filter((sender) => sender.id !== senderId);
    return route.fulfill({ status: 204, headers: CORS_HEADERS });
  }

  function failNextCategorySave() {
    categorySaveFails = true;
  }

  function holdNextCategorySave() {
    const { gate, release } = createGate();
    categorySaveGate = gate;
    return release;
  }

  function failCategoryLoads() {
    categoryLoadFails = true;
    return () => {
      categoryLoadFails = false;
    };
  }

  async function holdCategoryChange() {
    const held = categorySaveGate;
    categorySaveGate = null;
    await held;
  }

  async function handleCategory(route: Route, categoryId: string | undefined) {
    const method = route.request().method();
    if (method === 'GET') {
      // A 400, so the request client adds no retry of its own.
      return categoryLoadFails
        ? problem(route, 400, 'Bad Request')
        : reply(route, { categories });
    }
    if (method === 'DELETE') {
      categoryRequests.push({ method, categoryId });
      await holdCategoryChange();
      categories = categories.filter((category) => category.id !== categoryId);
      return route.fulfill({ status: 204, headers: CORS_HEADERS });
    }
    const body: UpdateEmailCategoryRequest = route.request().postDataJSON();
    categoryRequests.push({ method, categoryId, body });
    await holdCategoryChange();
    if (categorySaveFails) {
      categorySaveFails = false;
      return problem(route, 400, 'Bad Request');
    }
    const current = categories.find((category) => category.id === categoryId);
    const category: EmailCategory = {
      id: `category-${categoryRequests.length}`,
      accountId: 'stub-account',
      name: '',
      description: '',
      color: '',
      autoDraft: false,
      createdAt: NOW,
      updatedAt: NOW,
      ...current,
      ...body,
    };
    categories = categories
      .filter((candidate) => candidate.id !== category.id)
      .concat(category)
      .sort((left, right) => left.name.localeCompare(right.name));
    return reply(route, { category });
  }

  function failNextDiscard() {
    discardFails = true;
  }

  function failNextSave() {
    saveFails = true;
  }

  function markGenerating(draftId: string) {
    const draft = drafts.get(draftId);
    if (draft) {
      drafts.set(draftId, { ...draft, status: 'generating' });
    }
  }

  function changeAttachments(
    draftId: string,
    attachments: EmailDraftAttachment[],
  ) {
    const draft = drafts.get(draftId);
    if (draft) {
      drafts.set(draftId, { ...draft, attachments });
    }
  }

  async function saveDraft(route: Route, draftId: string) {
    const body: UpdateEmailDraftRequest = route.request().postDataJSON();
    patches.push({ draftId, body });
    const held = saveGate;
    saveGate = null;
    await held;
    if (saveFails) {
      saveFails = false;
      return problem(route, 400, 'Bad Request');
    }
    const current = drafts.get(draftId);
    if (!current) {
      return route.fulfill({ status: 404, headers: CORS_HEADERS });
    }
    if (current.status === 'discarded') {
      return problem(route, 400, 'Draft is already discarded');
    }
    const { flush: _flush, removedAttachmentIds = [], ...fields } = body;
    const draft: EmailDraft = {
      ...current,
      ...fields,
      attachments: current.attachments.filter(
        ({ id }) => !removedAttachmentIds.includes(id),
      ),
    };
    drafts.set(draftId, draft);
    const response: EmailDraftResponse = { draft };
    return reply(route, response);
  }

  async function discardDraft(route: Route, draftId: string) {
    const held = discardGate;
    discardGate = null;
    await held;
    const current = drafts.get(draftId);
    if (!current || discardFails) {
      discardFails = false;
      return problem(route, 500, 'Server Error');
    }
    const draft: EmailDraft = { ...current, status: 'discarded' };
    drafts.set(draftId, draft);
    return reply(route, { draft });
  }

  function createDraft(route: Route) {
    const { kind, threadId, replyAll }: CreateEmailDraftRequest = route
      .request()
      .postDataJSON();
    const thread = threads.find((candidate) => candidate.threadId === threadId);
    if (!thread) {
      return problem(route, 404, 'Not Found');
    }
    const detail = findDetail(thread.threadId) ?? toDetail(thread);
    const message = detail.messages.at(-1);
    // Only a received message: the full rule belongs to the API.
    const others = [...(message?.to ?? []), ...(message?.cc ?? [])].filter(
      ({ email }) => email !== OWN_EMAIL,
    );
    const draft: EmailDraft = {
      ...toDraft(thread),
      id: CREATED_DRAFT_ID,
      kind,
      cc: replyAll ? others : [],
      subject: `Fwd: ${thread.subject}`,
    };
    drafts.set(draft.id, draft);
    return reply(route, { draft });
  }

  function triggerDraft(route: Route) {
    const body: TriggerEmailDraftRequest = route.request().postDataJSON();
    triggeredDrafts.push(body);
    const thread = threads.find(
      (candidate) => candidate.threadId === body.threadId,
    );
    if (!thread) {
      return problem(route, 404, 'Not Found');
    }
    const draft: EmailDraft = {
      ...toDraft(thread, 'ai'),
      id: CREATED_DRAFT_ID,
      status: 'generating',
    };
    drafts.set(draft.id, draft);
    return route.fulfill({ status: 202, headers: CORS_HEADERS });
  }

  function findDetail(threadId: string) {
    return details.find((detail) => detail.thread.id === threadId);
  }

  function listThreads(route: Route, query: URLSearchParams) {
    const rows = summaries.filter(
      (row) =>
        (!query.get('unreadOnly') || row.isUnread) &&
        (!query.get('starredOnly') || row.isStarred),
    );
    const perPage = overrides.threadsPerPage ?? rows.length;
    const start = (Number(query.get('page') ?? 1) - 1) * perPage;
    return reply(route, {
      threads: rows.slice(start, start + perPage),
      hasMore: rows.length > start + perPage,
    });
  }

  function markRead(route: Route, threadId: string) {
    const { read }: { read: boolean } = route.request().postDataJSON();
    summaries = summaries.map((row) =>
      row.id === threadId ? { ...row, isUnread: !read } : row,
    );
    const thread = threads.find((candidate) => candidate.threadId === threadId);
    const detail = findDetail(threadId) ?? toDetail(thread ?? ALPHA);
    const messages = detail.messages.map(({ body: _body, ...message }) => ({
      ...message,
      isUnread: !read,
    }));
    return reply(route, { messages });
  }

  function trashThreads(route: Route) {
    const { threadIds }: { threadIds: string[] } = route
      .request()
      .postDataJSON();
    bulkTrashed.push(threadIds);
    summaries = summaries.filter((row) => !threadIds.includes(row.id));
    const results = threadIds.map((threadId) => ({ threadId, ok: true }));
    return reply(route, { results });
  }

  await page.route(`${API_URL}/email/**`, (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const [, , resource, id, action] = url.pathname.split('/');

    if (resource === 'draft' && id === 'trigger') {
      return triggerDraft(route);
    }
    if (resource === 'draft' && id && action === 'discard') {
      return discardDraft(route, id);
    }
    if (resource === 'draft' && !id && request.method() === 'POST') {
      return createDraft(route);
    }
    if (resource === 'draft' && id && request.method() === 'PATCH') {
      return saveDraft(route, id);
    }
    if (resource === 'draft' && id) {
      return reply(route, { draft: drafts.get(id) });
    }
    if (resource === 'draft') {
      const threadId = url.searchParams.get('threadId');
      const response: EmailDraftListResponse = {
        drafts: [...drafts.values()].filter(
          (draft) =>
            draft.status !== 'discarded' &&
            (!threadId || draft.threadId === threadId),
        ),
      };
      return reply(route, response);
    }
    if (resource === 'thread' && id === 'bulk') {
      return trashThreads(route);
    }
    if (resource === 'thread' && id && action === 'read') {
      return markRead(route, id);
    }
    if (resource === 'search') {
      const query = (url.searchParams.get('q') ?? '').toLowerCase();
      const found = (overrides.searchResults ?? []).filter((row) =>
        row.subject?.toLowerCase().includes(query),
      );
      return reply(route, { threads: found, nextPageToken: null });
    }
    if (resource === 'thread' && id) {
      if (threadLoadsFail) return problem(route, 400, 'Bad Request');
      const detail = findDetail(id);
      if (detail) return reply(route, detail);
      const thread = threads.find((candidate) => candidate.threadId === id);
      return thread ? reply(route, toDetail(thread)) : route.abort();
    }
    if (resource === 'thread') {
      return listThreads(route, url.searchParams);
    }
    if (resource === 'account' && id === 'disconnect') {
      return disconnect(route);
    }
    if (resource === 'account' && id === 'settings') {
      return saveSettings(route);
    }
    if (resource === 'account') {
      return readAccount(route);
    }
    if (resource === 'auto-draft-sender' && id) {
      return removeSender(route, decodeURIComponent(id));
    }
    if (resource === 'auto-draft-sender') {
      return request.method() === 'POST'
        ? addSender(route)
        : reply(route, { senders });
    }
    if (resource === 'category') {
      return handleCategory(route, id);
    }
    return reply(route, { attachments: overrides.attachments ?? [] });
  });

  return {
    finishSync,
    failThreadLoads,
    patches,
    changeAttachments,
    holdNextSave,
    holdNextDiscard,
    failNextDiscard,
    failNextSave,
    markGenerating,
    bulkTrashed,
    triggeredDrafts,
    disconnectRequests,
    holdNextAccount,
    settingsPatches,
    addedSenders,
    categoryRequests,
    failNextCategorySave,
    holdNextCategorySave,
    failCategoryLoads,
  };
}
