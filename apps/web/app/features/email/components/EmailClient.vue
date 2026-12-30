<script setup lang="ts">
import { useQueryClient } from '@tanstack/vue-query';
import { toast } from '~/lib/toast';
import { Button } from '~/components/ui/button';
import { useIntegrationErrorToast } from '~/features/integrations/composables/useIntegrationErrorToast';
import { INTEGRATION_ERROR_QUERY_PARAM } from '~/features/integrations/lib/integration-meta';
import EmailConnectPrompt from '~/features/email/components/EmailConnectPrompt.vue';
import EmailDraftList from '~/features/email/components/EmailDraftList.vue';
import EmailDraftPanel from '~/features/email/components/EmailDraftPanel.vue';
import EmailEmptyState from '~/features/email/components/EmailEmptyState.vue';
import EmailFilterChips from '~/features/email/components/EmailFilterChips.vue';
import EmailListHeader from '~/features/email/components/EmailListHeader.vue';
import EmailReconnectBanner from '~/features/email/components/EmailReconnectBanner.vue';
import EmailSearchScopeRow from '~/features/email/components/EmailSearchScopeRow.vue';
import EmailSelectionBar from '~/features/email/components/EmailSelectionBar.vue';
import EmailSidebar from '~/features/email/components/EmailSidebar.vue';
import EmailThreadList from '~/features/email/components/EmailThreadList.vue';
import EmailThreadView from '~/features/email/components/EmailThreadView.vue';
import { useGetEmailAccount } from '~/features/email/composables/useEmailAccountApi';
import { useGetEmailCategories } from '~/features/email/composables/useEmailCategoryApi';
import {
  MAIL_CONNECT_CALLBACK_PARAM,
  MAIL_RECONNECT_CALLBACK_PARAM,
  isEmailIntegrationId,
  useEmailConnectFlow,
} from '~/features/email/composables/useEmailConnectFlow';
import {
  useCreateEmailDraft,
  useGetAllDrafts,
  useGetEmailDraft,
} from '~/features/email/composables/useEmailDraftApi';
import { useSearchEmail } from '~/features/email/composables/useEmailSearchApi';
import { useGetEmailThreads } from '~/features/email/composables/useEmailThreadApi';
import { useEmailThreadSelection } from '~/features/email/composables/useEmailThreadSelection';
import { isManualAccountSyncActive } from '~/features/email/lib/email-account-sync-poll';
import {
  hasQuickFilters,
  NO_QUICK_FILTERS,
} from '~/features/email/lib/threads/email-quick-filters';
import type { EmailQuickFilters } from '~/features/email/lib/threads/email-quick-filters';
import { firstQueryValue } from '~/lib/route-query';
import type {
  EmailDraft,
  EmailFolder,
  EmailThreadListFilters,
  EmailThreadSummary,
} from '~/features/email/types';

// Feature container for /mail (Vue best-practices: route view stays thin,
// composition lives here): owns the connect gate, filters/search state, and
// the three panes, delegating rendering to EmailSidebar/EmailThreadList/
// EmailThreadView. app/pages/mail/[[threadId]].vue (one route record for
// both /mail and /mail/:threadId, so opening a thread updates this
// component's prop instead of unmounting/remounting it - that page-boundary
// remount used to reset EmailThreadList's scroll position on every open) and
// app/pages/mail/draft/[draftId].vue just forward their route param in here -
// `threadId` and `draftId` are mutually exclusive.
const props = defineProps<{ threadId?: string; draftId?: string }>();

// Composables
const route = useRoute();
const router = useRouter();
const queryClient = useQueryClient();
const { t } = useI18n();
const { data: accountData, isLoading: isAccountLoading } = useGetEmailAccount();
const { finishConnect, finishReconnect } = useEmailConnectFlow();
// Read before the toast composable strips the param from the URL.
const returnedWithError = Boolean(route.query[INTEGRATION_ERROR_QUERY_PARAM]);
useIntegrationErrorToast();
const { mutateAsync: createDraft, isPending: isCreatingDraft } =
  useCreateEmailDraft();

// Finish the connect/reconnect flow on return from the OAuth provider
// (useEmailConnectFlow.ts). Both finish*() calls already toast their own
// error; mutateAsync still rejects afterwards, so this catches and swallows
// it instead of leaving an unhandled rejection.
onMounted(async () => {
  // A failed return from the provider carries integration_error and has nothing to finish.
  if (returnedWithError) return;

  try {
    const connectProvider = firstQueryValue(
      route.query[MAIL_CONNECT_CALLBACK_PARAM],
    );
    const reconnectProvider = firstQueryValue(
      route.query[MAIL_RECONNECT_CALLBACK_PARAM],
    );
    if (connectProvider && isEmailIntegrationId(connectProvider)) {
      const { [MAIL_CONNECT_CALLBACK_PARAM]: _discarded, ...rest } =
        route.query;
      await router.replace({ query: rest });
      await finishConnect(connectProvider);
    } else if (reconnectProvider && isEmailIntegrationId(reconnectProvider)) {
      const { [MAIL_RECONNECT_CALLBACK_PARAM]: _discarded, ...rest } =
        route.query;
      await router.replace({ query: rest });
      await finishReconnect(reconnectProvider);
    }
  } catch {
    // Already toasted by useEmailConnectFlow.ts's own mutation onError.
  }
});

// Nav (240) + narrowest list (352) + narrowest reading pane (600) is 1192, less the main panel's 2px border.
const NAV_OPEN_MIN_WIDTH = 1190;
const SEARCH_DEBOUNCE_MS = 300;

// Refs
const searchText = ref('');
const searchQuery = ref('');
const isNavFolded = useLocalStorage('mail-nav:folded', false);
const mailRoot = useTemplateRef<HTMLDivElement>('mailRoot');
const { width: mailWidth } = useElementSize(mailRoot);

// Watchers
// Reads the field when it fires, so a pending call can't bring back a cleared search.
const applySearch = useDebounceFn(() => {
  searchQuery.value = searchText.value.trim();
}, SEARCH_DEBOUNCE_MS);
watch(searchText, applySearch);

// Computed
const isConnected = computed(() => accountData.value?.connected === true);
const account = computed(() => accountData.value?.account ?? null);
// Hidden while the sync after a reconnect runs, so it never contradicts the footer's "Syncing…".
const needsReconnect = computed(
  () =>
    account.value?.syncState === 'reauth_required' &&
    !isManualAccountSyncActive.value,
);
const isSearching = computed(() => searchQuery.value.length > 0);
// Width 0 means not measured yet.
const isNavNarrow = computed(
  () => mailWidth.value > 0 && mailWidth.value < NAV_OPEN_MIN_WIDTH,
);
// Connect queues the first sync; until it lands, an empty inbox means "not loaded yet", not "no mail".
const isAwaitingFirstSync = computed(
  () =>
    account.value?.lastSyncedAt === null &&
    (account.value.syncState === 'idle' ||
      account.value.syncState === 'syncing'),
);

// A failed sync (manual or cron) gets its own toast - this is the single
// place that observes the syncing -> settled transition regardless of
// trigger source, so it's the one spot that needs to surface it. Doesn't
// also invalidate threads here: a *fast* sync can finish between two poll
// ticks and never get caught mid-'syncing' at all (same gap
// email-account-sync-poll.ts's lastSyncedAt check exists for), so thread
// invalidation is driven by the lastSyncedAt watcher below instead, which
// catches every completed sync regardless of whether 'syncing' was ever
// observed. A failed sync doesn't move lastSyncedAt, which is exactly why
// the error toast still needs this syncState-based watcher.
watch(
  () => account.value?.syncState,
  (syncState, previousSyncState) => {
    if (previousSyncState === 'syncing' && syncState === 'error') {
      toast.error(t('email.sync.syncFailed'));
    }
  },
);

// New mail may have landed whenever lastSyncedAt actually advances -
// covers cron syncs and every manual sync (slow or fast), all in one
// place, without needing to know anything about syncState timing.
watch(
  () => account.value?.lastSyncedAt,
  (lastSyncedAt, previousLastSyncedAt) => {
    // `previousLastSyncedAt === undefined` is the initial account-data
    // arrival (nothing to invalidate yet, not a completed sync).
    if (
      previousLastSyncedAt === undefined ||
      lastSyncedAt === previousLastSyncedAt
    )
      return;
    queryClient.invalidateQueries({ queryKey: ['email', 'threads'] });
  },
);

const folderQuery = computed(() => firstQueryValue(route.query.folder));
const categoryId = computed(() => firstQueryValue(route.query.categoryId));
const labelId = computed(() => firstQueryValue(route.query.labelId));
const unreadOnly = computed(() => firstQueryValue(route.query.unread) === '1');
const starredOnly = computed(
  () => firstQueryValue(route.query.starred) === '1',
);
const dateFrom = computed(() => firstQueryValue(route.query.dateFrom));
const dateTo = computed(() => firstQueryValue(route.query.dateTo));

// Drafts is a client-only pseudo-folder: `?folder=drafts` selects it exactly
// like any other folder (same query-param mechanism, same list +
// reading-pane layout, no navigation to a different page), but it isn't part
// of the server-validated `EmailFolder`/emailFolderEnum, so it never reaches
// `filters.folder` - the thread-list query is skipped entirely while active
// and the row data comes from `useGetAllDrafts` instead.
const isDraftsView = computed(
  () =>
    folderQuery.value === 'drafts' &&
    !categoryId.value &&
    !labelId.value &&
    !isSearching.value,
);

const folder = computed<EmailFolder | null>(() => {
  if (isDraftsView.value) return null;
  return (folderQuery.value as EmailFolder | null) ?? 'inbox';
});

const filters = computed<EmailThreadListFilters>(() => ({
  folder: categoryId.value || labelId.value ? null : folder.value,
  categoryId: categoryId.value,
  labelId: labelId.value,
  unreadOnly: unreadOnly.value,
  starredOnly: starredOnly.value,
  dateFrom: dateFrom.value,
  dateTo: dateTo.value,
}));

const selection = useEmailThreadSelection(filters);
const threadsQuery = useGetEmailThreads(filters, () => !isDraftsView.value);
const searchResult = useSearchEmail(searchQuery);
const categoriesQuery = useGetEmailCategories();
// Always fetched (not just in drafts view): also drives the sidebar count and
// the per-thread "Draft" indicator badge in every other folder.
const allDraftsQuery = useGetAllDrafts();

// `/mail/draft/:draftId` (new mail, no thread below it). Only
// fetches once a draftId is actually being viewed; a 404 (draft already
// sent/discarded elsewhere) surfaces as `standaloneDraftQuery.isError`,
// rendered as a "not found" message rather than an error toast.
const isDraftRoute = computed(() => !!props.draftId);
const standaloneDraftId = computed(() => props.draftId ?? null);
const standaloneDraftQuery = useGetEmailDraft(standaloneDraftId);
const standaloneDraft = computed(
  () => standaloneDraftQuery.data.value?.draft ?? null,
);

const listThreads = computed<EmailThreadSummary[]>(() => {
  if (isSearching.value) return searchResult.data.value?.threads ?? [];
  return threadsQuery.data.value?.pages.flatMap((page) => page.threads) ?? [];
});

const listThreadIds = computed(() =>
  listThreads.value.map((thread) => thread.id),
);

// Read-only label filters, derived from whatever labels appear on the
// currently loaded threads (there is no label-listing endpoint). Gmail's
// system labels are excluded since folders/starred/unread already cover
// them; Outlook's labelIds are category display names, so all of them show.
const GMAIL_SYSTEM_LABEL_DENYLIST = new Set([
  'INBOX',
  'SENT',
  'TRASH',
  'SPAM',
  'DRAFT',
  'UNREAD',
  'STARRED',
  'IMPORTANT',
  'CATEGORY_PERSONAL',
]);
const availableLabels = computed(() => {
  const pages = threadsQuery.data.value?.pages ?? [];
  const isGmail = account.value?.integrationId === 'gmail';
  const labels = new Set<string>();
  for (const page of pages) {
    for (const thread of page.threads) {
      for (const labelId of thread.labelIds) {
        if (isGmail && GMAIL_SYSTEM_LABEL_DENYLIST.has(labelId)) continue;
        labels.add(labelId);
      }
    }
  }
  return Array.from(labels).sort();
});

const allDrafts = computed<EmailDraft[]>(
  () => allDraftsQuery.data.value?.drafts ?? [],
);
const waitingAgentDraftCount = computed(
  () =>
    allDrafts.value.filter(
      (draft) => draft.origin === 'ai' && draft.status === 'ready',
    ).length,
);
const hasAgentDrafts = computed(() => waitingAgentDraftCount.value > 0);
// A first sync, a loading list and an empty list leave nothing to open.
const hasConversationToChoose = computed(() => {
  if (isAwaitingFirstSync.value) return false;
  if (isDraftsView.value) return allDrafts.value.length > 0;
  return listThreads.value.length > 0;
});

// Functions
function pushFilterQuery(query: Record<string, string>) {
  router.push({ path: '/mail', query });
}

// unread/starred/dateFrom/dateTo AND on top of whichever folder/category/
// label is selected, so every navigation (which replaces the whole query)
// has to re-include them explicitly, applying any override.
function buildFilterQuery(
  selection: Record<string, string>,
  overrides: Partial<EmailQuickFilters> = {},
): Record<string, string> {
  const next: EmailQuickFilters = { ...filters.value, ...overrides };

  return {
    ...selection,
    ...(next.unreadOnly ? { unread: '1' } : {}),
    ...(next.starredOnly ? { starred: '1' } : {}),
    ...(next.dateFrom ? { dateFrom: next.dateFrom } : {}),
    ...(next.dateTo ? { dateTo: next.dateTo } : {}),
  };
}

function currentSelectionQuery(): Record<string, string> {
  if (categoryId.value) return { categoryId: categoryId.value };
  if (labelId.value) return { labelId: labelId.value };
  if (folderQuery.value) return { folder: folderQuery.value };
  return {};
}

function clearSearch() {
  searchText.value = '';
  searchQuery.value = '';
}

function selectFolder(next: EmailFolder) {
  clearSearch();
  pushFilterQuery(buildFilterQuery({ folder: next }));
}

function selectDrafts() {
  clearSearch();
  pushFilterQuery(buildFilterQuery({ folder: 'drafts' }));
}

function selectCategory(id: string) {
  clearSearch();
  pushFilterQuery(buildFilterQuery({ categoryId: id }));
}

function selectLabel(id: string) {
  clearSearch();
  pushFilterQuery(buildFilterQuery({ labelId: id }));
}

function changeQuickFilters(overrides: Partial<EmailQuickFilters>) {
  pushFilterQuery(buildFilterQuery(currentSelectionQuery(), overrides));
}

function openThread(id: string) {
  router.push({ path: `/mail/${id}`, query: route.query });
}

/** A draft with a thread opens the thread view (EmailDraftPanel renders inline there, same as today); a threadless ('new') draft opens its own standalone route. */
function openDraft(draft: EmailDraft) {
  const path = draft.threadId
    ? `/mail/${draft.threadId}`
    : `/mail/draft/${draft.id}`;
  router.push({ path, query: route.query });
}

function loadMoreThreads() {
  if (threadsQuery.hasNextPage.value) threadsQuery.fetchNextPage();
}

// Compose creates the local draft row up front,
// then routes to its own page - EmailDraftPanel is the
// only surface that ever renders it, there's no more modal to open here. A
// `kind: 'new'` draft carries no `threadId`, so it can never hit the
// one-active-draft-per-thread 409; the catch here only stops a failed
// create (already toasted by the mutation's onError) from also surfacing as
// an unhandled promise rejection.
async function handleCompose() {
  try {
    const { draft } = await createDraft({ kind: 'new' });
    router.push({ path: `/mail/draft/${draft.id}` });
  } catch {
    // Already toasted by the mutation's onError.
  }
}
</script>

<template>
  <div v-if="isAccountLoading" class="flex h-full items-center justify-center">
    <Spinner />
  </div>
  <EmailConnectPrompt v-else-if="!isConnected" />
  <div v-else class="flex h-full min-h-0 flex-col">
    <EmailReconnectBanner
      v-if="account && needsReconnect"
      class="shrink-0"
      :integration-id="account.integrationId"
    />
    <div ref="mailRoot" class="flex min-h-0 flex-1">
      <!-- Sidebar -->
      <EmailSidebar
        v-if="account"
        :account="account"
        :categories="
          isAwaitingFirstSync
            ? []
            : (categoriesQuery.data.value?.categories ?? [])
        "
        :labels="isAwaitingFirstSync ? [] : availableLabels"
        :folder="filters.folder"
        :category-id="filters.categoryId"
        :label-id="filters.labelId"
        :is-searching="isSearching"
        :is-drafts-view="isDraftsView"
        :drafts-count="allDrafts.length"
        :has-agent-drafts="hasAgentDrafts"
        :is-composing="isCreatingDraft"
        :collapsed="isNavFolded || isNavNarrow"
        :is-narrow="isNavNarrow"
        @compose="handleCompose"
        @toggle-fold="isNavFolded = !isNavFolded"
        @select-folder="selectFolder"
        @select-drafts="selectDrafts"
        @select-category="selectCategory"
        @select-label="selectLabel"
      />
      <!-- The list gives way first: 384 down to 352, before the reading pane leaves 600. -->
      <div class="flex w-96 min-w-88 shrink-9999 flex-col border-r">
        <EmailSelectionBar
          v-if="selection.count.value > 0"
          :selected-ids="selection.selectedIds.value"
          :loaded-ids="listThreadIds"
          :is-over-cap="selection.isOverCap.value"
          :active-thread-id="props.threadId ?? null"
          :filters="filters"
          @select-all="selection.selectAll(listThreadIds)"
          @clear="selection.clear"
        />
        <EmailListHeader
          v-else
          v-model="searchText"
          :filters="filters"
          :can-filter="!isDraftsView"
          :disabled="isAwaitingFirstSync"
          @clear-search="clearSearch"
          @change-filters="changeQuickFilters"
        />
        <EmailSearchScopeRow
          v-if="isSearching && account"
          :integration-id="account.integrationId"
        />
        <EmailFilterChips
          v-else-if="!isDraftsView && hasQuickFilters(filters)"
          :filters="filters"
          @change="changeQuickFilters"
        />
        <!-- Drafts pseudo-folder list -->
        <EmailDraftList
          v-if="isDraftsView"
          :drafts="allDrafts"
          :active-draft-id="props.draftId ?? null"
          :active-thread-id="props.threadId ?? null"
          :is-loading="allDraftsQuery.isLoading.value"
          @open="openDraft"
        />
        <!-- Thread list -->
        <EmailThreadList
          v-else-if="account"
          :account="account"
          :threads="listThreads"
          :categories="categoriesQuery.data.value?.categories ?? []"
          :drafts="allDrafts"
          :active-thread-id="props.threadId ?? null"
          :selected-ids="selection.selectedIds.value"
          :is-loading="
            isSearching
              ? searchResult.isLoading.value
              : threadsQuery.isLoading.value
          "
          :is-fetching-next-page="threadsQuery.isFetchingNextPage.value"
          :has-next-page="
            !isSearching && (threadsQuery.hasNextPage.value ?? false)
          "
          :filters="filters"
          :search-query="searchQuery"
          :is-awaiting-first-sync="isAwaitingFirstSync"
          @open="openThread"
          @load-more="loadMoreThreads"
          @toggle-select="selection.toggle"
          @clear-filters="changeQuickFilters(NO_QUICK_FILTERS)"
          @clear-search="clearSearch"
        />
      </div>
      <!-- Reading pane -->
      <div class="flex min-w-0 grow basis-150 flex-col">
        <EmailThreadView
          v-if="props.threadId"
          :thread-id="props.threadId"
          :filters="filters"
        />
        <template v-else>
          <div class="h-topbar shrink-0 border-b" />
          <!-- Draft view if draft-only route -->
          <div
            v-if="isDraftRoute"
            class="flex min-h-0 flex-1 flex-col px-8 py-6"
          >
            <div
              v-if="standaloneDraftQuery.isLoading.value"
              class="flex flex-1 items-center justify-center"
            >
              <Spinner />
            </div>
            <p
              v-else-if="standaloneDraftQuery.isError.value || !standaloneDraft"
              class="flex flex-1 items-center justify-center text-sm text-muted-foreground"
            >
              {{ t('email.draft.notFound') }}
            </p>
            <EmailDraftPanel
              v-else
              class="flex-1"
              :draft="standaloneDraft"
              :refetch-draft="standaloneDraftQuery.refetch"
            />
          </div>
          <EmailEmptyState
            v-else-if="hasConversationToChoose"
            icon="hugeicons:mail-01"
            :title="t('email.thread.noneOpenTitle')"
            :description="
              hasAgentDrafts
                ? t('email.thread.agentDraftsWaiting', waitingAgentDraftCount)
                : t('email.thread.selectPrompt')
            "
          >
            <template v-if="hasAgentDrafts && !isDraftsView" #actions>
              <Button
                type="button"
                variant="outline"
                size="sm"
                @click="selectDrafts"
              >
                {{ t('email.thread.showDrafts') }}
              </Button>
            </template>
          </EmailEmptyState>
        </template>
      </div>
    </div>
  </div>
</template>
