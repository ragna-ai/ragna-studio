import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryKey,
} from '@tanstack/vue-query';
import { toast } from '~/lib/toast';
import { emailKeys } from '~/features/email/composables/useEmailKeys';
import { buildSendDraftFormData } from '~/features/email/lib/attachments/email-send-form-data';
import type {
  CreateEmailDraftRequest,
  EmailDraft,
  EmailDraftEditableFields,
  EmailDraftListResponse,
  EmailDraftResponse,
  SendEmailDraftVariables,
  SendEmailResponse,
  TriggerEmailDraftRequest,
} from '~/features/email/types';
import { toErrorMessage, getProblemType, parseProblem } from '~/lib/api-error';
import { autosaveMutationOptions } from '~/composables/autosave/autosave-queue';

// Polling is the only way the UI learns that a `generating` draft settled.
const DRAFT_POLL_INTERVAL_MS = 2500;

function hasGeneratingDraft(data: EmailDraftListResponse | undefined): boolean {
  return data?.drafts.some((draft) => draft.status === 'generating') ?? false;
}

// Keeps polling after a trigger until the worker has created the row. Module-level to share across components.
/** The agent asked to draft, by thread id. */
const pendingDraftTriggers = reactive(new Map<string, string | null>());
const pendingDraftTriggerTimeouts = new Map<
  string,
  ReturnType<typeof setTimeout>
>();
// The worker may finish without creating a row, e.g. with no agent configured.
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

export function useIsDraftTriggerPending(
  threadId: MaybeRefOrGetter<string | null>,
) {
  return computed(() => {
    const id = toValue(threadId);
    return !!id && pendingDraftTriggers.has(id);
  });
}

export function useDraftTriggerAgentId(
  threadId: MaybeRefOrGetter<string | null>,
) {
  return computed(
    () => pendingDraftTriggers.get(toValue(threadId) ?? '') ?? null,
  );
}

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

  // Flipping the flag doesn't re-arm `refetchInterval` on an idle query, so refetch directly.
  watch(
    () => {
      const id = toValue(threadId);
      return !!id && pendingDraftTriggers.has(id);
    },
    (isPending) => {
      if (isPending) query.refetch();
    },
  );

  watch(query.data, (data) => {
    const id = toValue(threadId);
    if (id && data && data.drafts.length > 0) clearDraftTriggerPending(id);
  });

  return query;
}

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

/** No retry: a 404 means the draft was sent or discarded elsewhere. */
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
  /** Omitted for `useTriggerEmailDraft`, whose 202 response has no draft id. */
  draftId?: string;
  /** A `kind: 'new'` draft has no thread until it's sent. */
  threadId: string | null;
}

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

export function extractConflictingDraft(error: unknown): EmailDraft | null {
  if (getProblemType(error) !== 'email-draft-exists') return null;
  const draft = parseProblem(error)?.draft;
  return isEmailDraft(draft) ? draft : null;
}

/** A 409 is not toasted: callers recover the existing draft with `extractConflictingDraft`. */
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

interface AutosaveEmailDraftVariables extends EmailDraftEditableFields {
  draftId: string;
  /** Not sent to the API, only finds the thread's draft list in the cache. */
  threadId: string | null;
  flush: boolean;
}

/** A `new` draft has no thread. */
function draftListKeys(threadId: string | null): QueryKey[] {
  return threadId
    ? [emailKeys.allDrafts(), emailKeys.drafts(threadId)]
    : [emailKeys.allDrafts()];
}

/** So reopening the draft never shows older text. */
async function writeDraftToCache(
  queryClient: ReturnType<typeof useQueryClient>,
  variables: AutosaveEmailDraftVariables,
): Promise<void> {
  const { draftId, threadId } = variables;
  const removedIds = new Set(variables.removedAttachmentIds);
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
          attachments: draft.attachments.filter(
            ({ id }) => !removedIds.has(id),
          ),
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

/** The all-drafts list is shown beside the open thread, so it refetches instead of emptying. */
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

/** `useAutosave` reports failures, so nothing is toasted here. */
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

/** Reads the mutation cache, so it holds as soon as any caller starts a discard. */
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
  /** Not sent to the API, only for invalidation. */
  threadId: string | null;
}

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
  /** Not sent to the API. Null for a `new` draft, then the response's `threadId` is used. */
  threadId: string | null;
}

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

/** `$api<void>` is required: inferred from useMutation<void> it hits TS2321 (excessive stack depth). */
export function useTriggerEmailDraft() {
  const { $api } = useNuxtApp();
  const { t } = useI18n();
  const queryClient = useQueryClient();
  return useMutation<void, unknown, TriggerEmailDraftRequest>({
    mutationFn: (body) =>
      $api<void>('/email/draft/trigger', { method: 'POST', body }),
    // Pending before the request settles, so polling is on when onSuccess invalidates.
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
