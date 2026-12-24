import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryKey,
} from '@tanstack/vue-query';
import { toast } from '~/lib/toast';
import { emailKeys } from '~/features/email/composables/useEmailKeys';
import { buildSendDraftFormData } from '~/features/email/lib/email-send-form-data';
import type {
  CreateEmailDraftRequest,
  EmailDraft,
  EmailDraftEditableFields,
  EmailDraftListResponse,
  EmailDraftResponse,
  SendEmailDraftVariables,
  SendEmailResponse,
  TriggerEmailDraftRequest,
  UpdateEmailDraftRequest,
} from '~/features/email/types';
import { toErrorMessage, getProblemType, parseProblem } from '~/lib/api-error';
import { autosaveMutationOptions } from '~/composables/autosave/autosave-queue';

// Draft generation runs as an async worker job;
// polling is the only way the UI learns a `generating`
// draft turned `ready` (or failed back to a stale `generating` row).
const DRAFT_POLL_INTERVAL_MS = 2500;

function hasGeneratingDraft(data: EmailDraftListResponse | undefined): boolean {
  return data?.drafts.some((draft) => draft.status === 'generating') ?? false;
}

// Bridges the gap between POST /email/draft/trigger returning as soon as the
// job is enqueued (apps/api/src/services/email.service.ts,
// triggerEmailDraftForUser) and the worker actually creating the
// 'generating' row (apps/worker/src/mail/email-draft.service.ts,
// generateEmailDraft). Without this, useGetThreadDrafts's refetchInterval
// below is gated purely on drafts it already has: the refetch that fires
// right after the trigger call almost always lands before the worker's row
// exists, finds nothing, and - since nothing is generating - never polls
// again. The trigger button then just goes quiet with no loading state.
// Module-level so useTriggerEmailDraft (fired from EmailDraftTriggerButton)
// and useGetThreadDrafts (read from EmailThreadView, a different component)
// can share it.
/** The agent asked to draft, by thread id. */
const pendingDraftTriggers = reactive(new Map<string, string | null>());
const pendingDraftTriggerTimeouts = new Map<
  string,
  ReturnType<typeof setTimeout>
>();
// Safety net for a job that finishes without ever creating a row (e.g. no
// agent configured on the account - generateEmailDraft returns early): stop
// polling for it even though no draft ever showed up.
const PENDING_DRAFT_TRIGGER_TIMEOUT_MS = 30_000;

function markDraftTriggerPending(
  threadId: string,
  agentId: string | null,
): void {
  pendingDraftTriggers.set(threadId, agentId);
  clearTimeout(pendingDraftTriggerTimeouts.get(threadId));
  pendingDraftTriggerTimeouts.set(
    threadId,
    setTimeout(
      () => clearDraftTriggerPending(threadId),
      PENDING_DRAFT_TRIGGER_TIMEOUT_MS,
    ),
  );
}

function clearDraftTriggerPending(threadId: string): void {
  pendingDraftTriggers.delete(threadId);
  const timeout = pendingDraftTriggerTimeouts.get(threadId);
  if (timeout) {
    clearTimeout(timeout);
    pendingDraftTriggerTimeouts.delete(threadId);
  }
}

/**
 * Reactive read of whether a "Draft reply" trigger is still waiting on the
 * worker's row to show up. `useGetThreadDrafts`'s polling only surfaces a
 * draft once that row exists server-side; a view can watch this instead to
 * render an immediate placeholder for the gap between the click and the
 * first poll that actually finds something, rather than showing nothing.
 */
export function useIsDraftTriggerPending(
  threadId: MaybeRefOrGetter<string | null>,
) {
  return computed(() => {
    const id = toValue(threadId);
    return !!id && pendingDraftTriggers.has(id);
  });
}

/** The agent of a pending trigger, so the placeholder can name it. */
export function useDraftTriggerAgentId(
  threadId: MaybeRefOrGetter<string | null>,
) {
  return computed(
    () => pendingDraftTriggers.get(toValue(threadId) ?? '') ?? null,
  );
}

/** [GET] /email/draft?threadId=... */
export function useGetThreadDrafts(threadId: MaybeRefOrGetter<string | null>) {
  const { $api } = useNuxtApp();
  const query = useQuery<EmailDraftListResponse>({
    queryKey: emailKeys.drafts(threadId),
    queryFn: ({ signal }) =>
      $api<EmailDraftListResponse>('/email/draft', {
        method: 'GET',
        query: { threadId: toValue(threadId) },
        signal,
      }),
    enabled: () => !!toValue(threadId),
    refetchInterval: (query) => {
      if (hasGeneratingDraft(query.state.data)) return DRAFT_POLL_INTERVAL_MS;
      const id = toValue(threadId);
      return id && pendingDraftTriggers.has(id)
        ? DRAFT_POLL_INTERVAL_MS
        : false;
    },
  });

  // TanStack only re-evaluates/re-arms `refetchInterval` around an actual
  // fetch on this query (onSubscribe, setOptions, or a state transition from
  // its own fetch) - flipping the reactive `pendingDraftTriggers` map
  // in markDraftTriggerPending doesn't by itself make an already-idle
  // observer notice. Relying solely on the invalidateQueries call in
  // useTriggerEmailDraft's onSuccess is a race: on a fresh thread view it can
  // land before this query is done mounting, so polling silently never
  // starts until the next full remount. Watching the flag here and calling
  // `refetch()` directly closes that gap deterministically.
  watch(
    () => {
      const id = toValue(threadId);
      return !!id && pendingDraftTriggers.has(id);
    },
    (isPending) => {
      if (isPending) query.refetch();
    },
  );

  // Once the worker's row shows up (in any status), the check above already
  // covers further polling - clear the pending flag so it doesn't also
  // outlive the row via the timeout.
  watch(query.data, (data) => {
    const id = toValue(threadId);
    if (id && data && data.drafts.length > 0) clearDraftTriggerPending(id);
  });

  return query;
}

/**
 * [GET] /email/draft - omitting `threadId` returns every non-terminal draft
 * on the account. Drives both the Drafts pseudo-folder's row list and, via a
 * `threadId` lookup, the small "Draft" indicator on thread rows in every
 * other folder (EmailClient.vue).
 */
export function useGetAllDrafts() {
  const { $api } = useNuxtApp();
  return useQuery<EmailDraftListResponse>({
    queryKey: emailKeys.allDrafts(),
    queryFn: ({ signal }) =>
      $api<EmailDraftListResponse>('/email/draft', { method: 'GET', signal }),
    refetchInterval: (query) =>
      hasGeneratingDraft(query.state.data) ? DRAFT_POLL_INTERVAL_MS : false,
  });
}

/**
 * [GET] /email/draft/:draftId - the standalone `/mail/draft/:draftId` view
 * (new mail, no thread below it). 404 means the draft is gone (sent or
 * discarded elsewhere) - callers read `isError` for a "not found" state
 * rather than a toast; retries are disabled since a 404 won't turn into a
 * 200 on its own.
 */
export function useGetEmailDraft(draftId: MaybeRefOrGetter<string | null>) {
  const { $api } = useNuxtApp();
  return useQuery<EmailDraftResponse>({
    queryKey: emailKeys.draft(draftId),
    queryFn: ({ signal }) =>
      $api<EmailDraftResponse>(`/email/draft/${toValue(draftId)}`, {
        method: 'GET',
        signal,
      }),
    enabled: () => !!toValue(draftId),
    retry: false,
  });
}

interface DraftInvalidationTarget {
  /** Omitted for `useTriggerEmailDraft`, whose 202 response carries no draft id to key a refetch on. */
  draftId?: string;
  /** Nullable because a `kind: 'new'` draft has no thread until it's sent. */
  threadId: string | null;
}

/**
 * Every draft mutation touches the same read models: the single-draft view
 * (only when the draft's own id is known), the thread's draft list (only
 * when the draft has a thread), and the account-wide `allDrafts` list that
 * backs both the Drafts pseudo-folder and the thread-row indicator.
 */
function invalidateDraftQueries(
  queryClient: ReturnType<typeof useQueryClient>,
  { draftId, threadId }: DraftInvalidationTarget,
): void {
  if (draftId)
    queryClient.invalidateQueries({ queryKey: emailKeys.draft(draftId) });
  if (threadId)
    queryClient.invalidateQueries({ queryKey: emailKeys.drafts(threadId) });
  queryClient.invalidateQueries({ queryKey: emailKeys.allDrafts() });
}

function isEmailDraft(value: unknown): value is EmailDraft {
  return (
    typeof value === 'object' &&
    value !== null &&
    'id' in value &&
    typeof value.id === 'string'
  );
}

/**
 * Reads the existing draft off the `email-draft-exists` error of
 * `POST /email/draft` (one active draft per thread), so a caller can
 * focus it instead of surfacing the error as a toast. Returns `null` for
 * any other error.
 */
export function extractConflictingDraft(error: unknown): EmailDraft | null {
  if (getProblemType(error) !== 'email-draft-exists') return null;
  const draft = parseProblem(error)?.draft;
  return isEmailDraft(draft) ? draft : null;
}

/**
 * [POST] /email/draft - creates the local row for any of the five entry
 * points (new/reply/reply-all/forward/AI); the caller routes to or renders
 * the returned draft. A 409 (thread already has a non-terminal draft) is
 * deliberately not toasted here - callers use `extractConflictingDraft` to
 * recover the existing draft and handle it themselves.
 */
export function useCreateEmailDraft() {
  const { $api } = useNuxtApp();
  const { t } = useI18n();
  const queryClient = useQueryClient();
  return useMutation<EmailDraftResponse, unknown, CreateEmailDraftRequest>({
    mutationFn: (body) =>
      $api<EmailDraftResponse>('/email/draft', { method: 'POST', body }),
    onSuccess: ({ draft }, { threadId }) =>
      invalidateDraftQueries(queryClient, {
        draftId: draft.id,
        threadId: threadId ?? null,
      }),
    onError: (error) => {
      if (extractConflictingDraft(error)) return;
      toast.error(toErrorMessage(error, t('email.toast.draftCreateFailed')));
    },
  });
}

interface UpdateEmailDraftVariables extends UpdateEmailDraftRequest {
  draftId: string;
  /** Not sent to the API - only used locally to invalidate the right queries once the mutation settles. */
  threadId: string | null;
}

/**
 * [PATCH] /email/draft/:draftId - widened from its old content-only body to
 * the full editable set:
 * recipients, subject, body, and the forwarded-attachment set, any subset of
 * which a caller can send. EmailDraftPanel.vue's autosave debounces calls
 * into this by ~1s and always sends the full snapshot (simpler than tracking
 * per-field dirtiness); EmailThreadView.vue's reply-all recipient seeding
 * sends just `{ cc }`.
 */
export function useUpdateEmailDraft() {
  const { $api } = useNuxtApp();
  const { t } = useI18n();
  const queryClient = useQueryClient();
  return useMutation<EmailDraftResponse, unknown, UpdateEmailDraftVariables>({
    mutationFn: ({ draftId, threadId: _threadId, ...patch }) =>
      $api<EmailDraftResponse>(`/email/draft/${draftId}`, {
        method: 'PATCH',
        body: patch,
      }),
    onSuccess: (_, { draftId, threadId }) =>
      invalidateDraftQueries(queryClient, { draftId, threadId }),
    onError: (error) =>
      toast.error(toErrorMessage(error, t('email.toast.draftSaveFailed'))),
  });
}

interface AutosaveEmailDraftVariables extends EmailDraftEditableFields {
  draftId: string;
  /** Not sent to the API, only finds the thread's draft list in the cache. */
  threadId: string | null;
  flush: boolean;
}

/** The cached draft lists a draft shows up in. A `new` draft has no thread. */
function draftListKeys(threadId: string | null): QueryKey[] {
  return threadId
    ? [emailKeys.allDrafts(), emailKeys.drafts(threadId)]
    : [emailKeys.allDrafts()];
}

/** Writes the edits into every cached copy of the draft, so reopening it never shows older text. */
async function writeDraftToCache(
  queryClient: ReturnType<typeof useQueryClient>,
  variables: AutosaveEmailDraftVariables,
): Promise<void> {
  const { draftId, threadId } = variables;
  const withEdits = (draft: EmailDraft): EmailDraft =>
    draft.id === draftId
      ? {
          ...draft,
          to: variables.to,
          cc: variables.cc,
          bcc: variables.bcc,
          subject: variables.subject,
          content: variables.content,
          text: variables.text,
          attachments: variables.attachments,
        }
      : draft;
  const listKeys = draftListKeys(threadId);

  // A running read would put the old content back. The detail read is already cancelled.
  await Promise.all(
    listKeys.map((queryKey) => queryClient.cancelQueries({ queryKey })),
  );
  queryClient.setQueryData<EmailDraftResponse>(
    emailKeys.draft(draftId),
    (previous) => (previous ? { draft: withEdits(previous.draft) } : previous),
  );
  for (const queryKey of listKeys) {
    queryClient.setQueryData<EmailDraftListResponse>(queryKey, (previous) =>
      previous ? { drafts: previous.drafts.map(withEdits) } : previous,
    );
  }
}

/**
 * Makes the next visit read the draft from the server, not from unsaved text in the cache.
 * The all-drafts list is shown beside the open thread, so it refetches instead of emptying.
 */
export function useRemoveCachedEmailDraft() {
  const queryClient = useQueryClient();
  return (draftId: string, threadId: string | null) => {
    queryClient.removeQueries({
      queryKey: emailKeys.draft(draftId),
      exact: true,
    });
    if (threadId) {
      queryClient.removeQueries({
        queryKey: emailKeys.drafts(threadId),
        exact: true,
      });
    }
    void queryClient.invalidateQueries({ queryKey: emailKeys.allDrafts() });
  };
}

/**
 * [PATCH] /email/draft/:draftId for the composer autosave. Failures are
 * retried and reported by `useAutosave`, not toasted here.
 */
export function useAutosaveEmailDraft(draftId: MaybeRef<string>) {
  const { $api } = useNuxtApp();
  const queryClient = useQueryClient();
  return useMutation<EmailDraftResponse, unknown, AutosaveEmailDraftVariables>({
    ...autosaveMutationOptions(
      'email-draft',
      draftId,
      (variables: AutosaveEmailDraftVariables) =>
        emailKeys.draft(variables.draftId),
      (variables) => writeDraftToCache(queryClient, variables),
    ),
    mutationFn: ({ draftId, threadId: _threadId, ...patch }) =>
      $api<EmailDraftResponse>(`/email/draft/${draftId}`, {
        method: 'PATCH',
        body: patch,
      }),
    onSuccess: (_, { draftId, threadId }) => {
      // A refetch before the discard is through would bring the draft back.
      if (isDraftDiscarded(queryClient, draftId)) return;
      invalidateDraftQueries(queryClient, { draftId, threadId });
    },
  });
}

const DISCARD_DRAFT_MUTATION_KEY = ['email', 'discard-draft'] as const;

function isVariablesOfDraft(variables: unknown, draftId: string): boolean {
  return (
    typeof variables === 'object' &&
    variables !== null &&
    'draftId' in variables &&
    variables.draftId === draftId
  );
}

/**
 * True while the draft is being discarded and afterwards, false again when
 * discarding failed. Reads the mutation cache, so it holds from the moment
 * any caller of `useDiscardEmailDraft` starts.
 */
function isDraftDiscarded(
  queryClient: ReturnType<typeof useQueryClient>,
  draftId: string,
): boolean {
  return queryClient
    .getMutationCache()
    .findAll({ mutationKey: DISCARD_DRAFT_MUTATION_KEY })
    .some(
      ({ state }) =>
        state.status !== 'error' &&
        isVariablesOfDraft(state.variables, draftId),
    );
}

export function useIsEmailDraftDiscarded(draftId: string): () => boolean {
  const queryClient = useQueryClient();
  return () => isDraftDiscarded(queryClient, draftId);
}

interface DiscardEmailDraftVariables {
  draftId: string;
  /** Not sent to the API - only used locally to invalidate the right queries once the mutation settles. */
  threadId: string | null;
}

/** [POST] /email/draft/:draftId/discard */
export function useDiscardEmailDraft() {
  const { $api } = useNuxtApp();
  const { t } = useI18n();
  const queryClient = useQueryClient();
  return useMutation<EmailDraftResponse, unknown, DiscardEmailDraftVariables>({
    mutationKey: DISCARD_DRAFT_MUTATION_KEY,
    mutationFn: ({ draftId }) =>
      $api<EmailDraftResponse>(`/email/draft/${draftId}/discard`, {
        method: 'POST',
      }),
    // Gone at once. The refetch in onSettled brings it back if discarding failed.
    onMutate: async ({ draftId, threadId }) => {
      const listKeys = draftListKeys(threadId);
      await Promise.all(
        listKeys.map((queryKey) => queryClient.cancelQueries({ queryKey })),
      );
      for (const queryKey of listKeys) {
        queryClient.setQueryData<EmailDraftListResponse>(queryKey, (previous) =>
          previous
            ? { drafts: previous.drafts.filter(({ id }) => id !== draftId) }
            : previous,
        );
      }
    },
    onError: (error) =>
      toast.error(toErrorMessage(error, t('email.toast.draftDiscardFailed'))),
    onSettled: (_, __, { draftId, threadId }) =>
      invalidateDraftQueries(queryClient, { draftId, threadId }),
  });
}

interface SendEmailDraftMutationVariables extends SendEmailDraftVariables {
  /**
   * Not sent to the API (stripped before the request body is built) - only
   * used locally to invalidate the right thread caches. Null for a
   * `kind: 'new'` draft, which has no thread until this very send; the
   * response's own `threadId` covers invalidation in that case.
   */
  threadId: string | null;
}

/** [POST] /email/draft/:draftId/send - same multipart shape as /email/send. */
export function useSendEmailDraft() {
  const { $api } = useNuxtApp();
  const { t } = useI18n();
  const queryClient = useQueryClient();
  return useMutation<
    SendEmailResponse,
    unknown,
    SendEmailDraftMutationVariables
  >({
    mutationFn: ({ draftId, threadId: _threadId, ...input }) =>
      $api<SendEmailResponse>(`/email/draft/${draftId}/send`, {
        method: 'POST',
        body: buildSendDraftFormData(input),
      }),
    onSuccess: (result, { draftId, threadId }) => {
      invalidateDraftQueries(queryClient, {
        draftId,
        threadId: threadId ?? result.threadId,
      });
      queryClient.invalidateQueries({
        queryKey: emailKeys.thread(result.threadId),
      });
      queryClient.invalidateQueries({ queryKey: ['email', 'threads'] });
      toast.success(t('email.toast.sent'));
    },
    onError: (error) =>
      toast.error(toErrorMessage(error, t('email.toast.sendFailed'))),
  });
}

/**
 * [POST] /email/draft/trigger - manual "Draft reply", enqueues and returns
 * 202. The explicit `$api<void>` generic is required here: left to
 * contextual inference from `useMutation<void, ...>`, TS tries to unify the
 * (fairly complex) overloaded `$api` return type against `void` and blows
 * its recursion budget (TS2321 "Excessive stack depth"). Every other
 * mutation in this file infers fine because its TData is a real response
 * shape, not `void`.
 */
export function useTriggerEmailDraft() {
  const { $api } = useNuxtApp();
  const { t } = useI18n();
  const queryClient = useQueryClient();
  return useMutation<void, unknown, TriggerEmailDraftRequest>({
    mutationFn: (body) =>
      $api<void>('/email/draft/trigger', { method: 'POST', body }),
    // Marked pending before the request even settles, not just on success:
    // the enqueue+row-creation race (see markDraftTriggerPending's doc
    // comment) means useGetThreadDrafts needs to already be polling by the
    // time onSuccess's invalidate fires its refetch.
    onMutate: ({ threadId, agentId }) =>
      markDraftTriggerPending(threadId, agentId ?? null),
    onSuccess: (_, { threadId }) =>
      invalidateDraftQueries(queryClient, { threadId }),
    onError: (error, { threadId }) => {
      clearDraftTriggerPending(threadId);
      toast.error(toErrorMessage(error, t('email.toast.replyDraftFailed')));
    },
  });
}
