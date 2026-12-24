<script setup lang="ts">
import { Button } from '~/components/ui/button';
import { Spinner } from '~/components/ui/spinner';
import EmailEmptyState from '~/features/email/components/EmailEmptyState.vue';
import EmailThreadListItem from '~/features/email/components/EmailThreadListItem.vue';
import { useCloseActiveThread } from '~/features/email/composables/useCloseActiveThread';
import {
  useSetThreadArchived,
  useSetThreadRead,
  useSetThreadStarred,
  useSetThreadTrashed,
} from '~/features/email/composables/useEmailThreadApi';
import { resultFolder } from '~/features/email/lib/threads/email-display';
import { hasQuickFilters } from '~/features/email/lib/threads/email-quick-filters';
import type {
  EmailAccount,
  EmailCategory,
  EmailDraft,
  EmailThreadListFilters,
  EmailThreadSummary,
} from '~/features/email/types';

// Props
const props = defineProps<{
  account: EmailAccount;
  threads: EmailThreadSummary[];
  categories: EmailCategory[];
  /** Every active draft on the account, for the per-row "Draft" badge. */
  drafts: EmailDraft[];
  activeThreadId: string | null;
  selectedIds: string[];
  isLoading: boolean;
  isFetchingNextPage: boolean;
  hasNextPage: boolean;
  filters: EmailThreadListFilters;
  /** The search results are shown for this query; empty outside a search. */
  searchQuery: string;
  isAwaitingFirstSync: boolean;
}>();

// Emits
const emit = defineEmits<{
  open: [string];
  loadMore: [];
  toggleSelect: [string];
  clearFilters: [];
  clearSearch: [];
}>();

// Composables
const { t } = useI18n();
const filtersRef = computed(() => props.filters);
const { mutate: archiveThread } = useSetThreadArchived(filtersRef);
const { mutate: trashThread } = useSetThreadTrashed(filtersRef);
const { mutate: starThread } = useSetThreadStarred(filtersRef);
const { mutate: setThreadRead } = useSetThreadRead();
const closeIfActive = useCloseActiveThread(() => props.activeThreadId);

// Computed
const isSearching = computed(() => props.searchQuery.length > 0);
const selectedIdSet = computed(() => new Set(props.selectedIds));
const categoryById = computed(
  () => new Map(props.categories.map((category) => [category.id, category])),
);
const draftByThreadId = computed(
  () => new Map(props.drafts.map((draft) => [draft.threadId, draft])),
);

// Functions
function handleArchive(threadId: string) {
  archiveThread({ threadId, archived: true });
  closeIfActive(threadId);
}

function handleTrash(threadId: string, trashed: boolean) {
  trashThread({ threadId, trashed });
  closeIfActive(threadId);
}

function categoryFor(thread: EmailThreadSummary): EmailCategory | null {
  return thread.categoryId
    ? (categoryById.value.get(thread.categoryId) ?? null)
    : null;
}
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col">
    <div v-if="props.isLoading" class="flex flex-1 items-center justify-center">
      <Spinner />
    </div>
    <EmailEmptyState
      v-else-if="
        props.threads.length === 0 && props.isAwaitingFirstSync && !isSearching
      "
      icon="spinner"
      :title="t('email.thread.firstSync')"
    />
    <EmailEmptyState
      v-else-if="props.threads.length === 0 && isSearching"
      icon="hugeicons:search-01"
      :title="t('email.search.noResultsTitle', { query: props.searchQuery })"
      :description="
        t('email.search.noResultsDescription', {
          hint: t(`email.sidebar.searchHint.${props.account.integrationId}`),
        })
      "
    >
      <template #actions>
        <Button
          type="button"
          variant="outline"
          size="sm"
          @click="emit('clearSearch')"
        >
          {{ t('email.search.clear') }}
        </Button>
      </template>
    </EmailEmptyState>
    <EmailEmptyState
      v-else-if="props.threads.length === 0 && hasQuickFilters(props.filters)"
      icon="hugeicons:filter-horizontal"
      :title="t('email.thread.noFilterResults')"
    >
      <template #actions>
        <Button
          type="button"
          variant="outline"
          size="sm"
          @click="emit('clearFilters')"
        >
          {{ t('email.thread.filters.clear') }}
        </Button>
      </template>
    </EmailEmptyState>
    <p
      v-else-if="props.threads.length === 0"
      class="flex flex-1 items-center justify-center px-6 text-center text-sm text-muted-foreground"
    >
      {{ t('email.thread.empty') }}
    </p>
    <ul v-else class="min-h-0 flex-1 overflow-y-auto">
      <!-- The `read` value to send is the current `isUnread`: unread sends read=true. -->
      <EmailThreadListItem
        v-for="thread in props.threads"
        :key="thread.id"
        :thread="thread"
        :category="categoryFor(thread)"
        :draft="draftByThreadId.get(thread.id) ?? null"
        :folder-tag="
          isSearching ? resultFolder(thread, props.account.integrationId) : null
        "
        :own-email="props.account.email"
        :is-active="thread.id === props.activeThreadId"
        :is-trashed-folder="props.filters.folder === 'trashed'"
        :is-selected="selectedIdSet.has(thread.id)"
        :selection-active="props.selectedIds.length > 0"
        @open="emit('open', thread.id)"
        @archive="handleArchive(thread.id)"
        @trash="(trashed) => handleTrash(thread.id, trashed)"
        @star="(value) => starThread({ threadId: thread.id, starred: value })"
        @toggle-read="
          setThreadRead({ threadId: thread.id, read: thread.isUnread })
        "
        @toggle-select="emit('toggleSelect', thread.id)"
      />
      <li v-if="props.hasNextPage" class="flex justify-center py-4">
        <Button
          :loading="props.isFetchingNextPage"
          variant="outline"
          size="sm"
          :disabled="props.isFetchingNextPage"
          @click="emit('loadMore')"
        >
          {{ t('email.thread.loadMore') }}
        </Button>
      </li>
    </ul>
  </div>
</template>
