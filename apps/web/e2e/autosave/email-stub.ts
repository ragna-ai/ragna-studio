import type { Page, Route } from '@playwright/test';
import type {
  EmailDraft,
  EmailDraftListResponse,
  EmailDraftResponse,
  EmailThreadDetailResponse,
  EmailThreadSummary,
  UpdateEmailDraftRequest,
} from '../../app/features/email/types';

const API_URL = 'http://localhost:3110';
const WEB_URL = 'http://localhost:3100';
const CORS_HEADERS = {
  'access-control-allow-origin': WEB_URL,
  'access-control-allow-credentials': 'true',
};
const NOW = '2026-01-01T12:00:00.000Z';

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

export interface StubMailbox {
  patches: DraftPatch[];
  /** Holds the next draft save until the returned function is called. */
  holdNextSave: () => () => void;
  /** Later reads report the draft as being written again, which closes its composer. */
  markGenerating: (draftId: string) => void;
}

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

function toDraft(thread: StubThread): EmailDraft {
  return {
    id: thread.draftId,
    accountId: 'stub-account',
    origin: 'user',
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

function toSummary(thread: StubThread): EmailThreadSummary {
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

function toDetail(thread: StubThread): EmailThreadDetailResponse {
  return {
    thread: toSummary(thread),
    messages: [
      {
        id: `${thread.threadId}-message`,
        from: { email: thread.recipient, name: null },
        to: [],
        cc: [],
        subject: thread.subject,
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

/** Answers every `/email/*` request from memory, so no mail account is needed. A PATCH changes later reads. */
export async function stubMailbox(page: Page): Promise<StubMailbox> {
  const threads = [ALPHA, BRAVO];
  const drafts = new Map(
    threads.map((thread) => [thread.draftId, toDraft(thread)]),
  );
  const patches: DraftPatch[] = [];
  let gate: Promise<void> | null = null;

  function holdNextSave() {
    let release!: () => void;
    gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    return release;
  }

  function markGenerating(draftId: string) {
    const draft = drafts.get(draftId);
    if (draft) {
      drafts.set(draftId, { ...draft, status: 'generating' });
    }
  }

  async function saveDraft(route: Route, draftId: string) {
    const body: UpdateEmailDraftRequest = route.request().postDataJSON();
    patches.push({ draftId, body });
    const held = gate;
    gate = null;
    await held;
    const current = drafts.get(draftId);
    if (!current) {
      return route.fulfill({ status: 404, headers: CORS_HEADERS });
    }
    const { flush: _flush, ...fields } = body;
    const draft: EmailDraft = { ...current, ...fields };
    drafts.set(draftId, draft);
    const response: EmailDraftResponse = { draft };
    return reply(route, response);
  }

  await page.route(`${API_URL}/email/**`, (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const [, , resource, id] = url.pathname.split('/');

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
          (draft) => !threadId || draft.threadId === threadId,
        ),
      };
      return reply(route, response);
    }
    if (resource === 'thread' && id) {
      const thread = threads.find((candidate) => candidate.threadId === id);
      return thread ? reply(route, toDetail(thread)) : route.abort();
    }
    if (resource === 'thread') {
      return reply(route, { threads: threads.map(toSummary), hasMore: false });
    }
    if (resource === 'account') {
      return reply(route, {
        connected: true,
        account: {
          id: 'stub-account',
          email: 'me@example.com',
          integrationId: 'gmail',
          defaultAgentId: null,
          syncState: 'idle',
          lastSyncedAt: NOW,
        },
      });
    }
    if (resource === 'category') {
      return reply(route, { categories: [] });
    }
    return reply(route, { attachments: [] });
  });

  return { patches, holdNextSave, markGenerating };
}
