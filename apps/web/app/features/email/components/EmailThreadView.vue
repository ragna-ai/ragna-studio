<script setup lang="ts">
import { Spinner } from '~/components/ui/spinner';
import EmailCategoryBadge from '~/features/email/components/EmailCategoryBadge.vue';
import EmailDraftPanel from '~/features/email/components/EmailDraftPanel.vue';
import EmailDraftWriting from '~/features/email/components/EmailDraftWriting.vue';
import EmailMessageItem from '~/features/email/components/EmailMessageItem.vue';
import EmailReplyActions from '~/features/email/components/EmailReplyActions.vue';
import EmailThreadHeaderActions from '~/features/email/components/EmailThreadHeaderActions.vue';
import { useGetEmailAccount } from '~/features/email/composables/useEmailAccountApi';
import { useGetEmailCategories } from '~/features/email/composables/useEmailCategoryApi';
import {
  extractConflictingDraft,
  useCreateEmailDraft,
  useDiscardEmailDraft,
  useDraftTriggerAgentId,
  useGetThreadDrafts,
  useIsDraftTriggerPending,
} from '~/features/email/composables/useEmailDraftApi';
import {
  useGetEmailThread,
  useSetThreadArchived,
  useSetThreadRead,
  useSetThreadStarred,
  useSetThreadTrashed,
} from '~/features/email/composables/useEmailThreadApi';
import { MAIL_DRAFT_PANEL_CLASS } from '~/features/email/lib/threads/email-display';
import { canReplyAll } from '~/features/email/lib/recipients/reply-all';
import type {
  EmailDraftKind,
  EmailThreadListFilters,
} from '~/features/email/types';

// Props
const props = defineProps<{
  threadId: string;
  filters: EmailThreadListFilters;
}>();

// Composables
const { t } = useI18n();
const router = useRouter();
const { confirm } = useConfirmDialog();
const threadIdRef = computed(() => props.threadId);
const filtersRef = computed(() => props.filters);
const { data, isLoading, isError } = useGetEmailThread(threadIdRef);
const { data: draftsData, refetch: refetchDrafts } =
  useGetThreadDrafts(threadIdRef);
const isDraftTriggerPending = useIsDraftTriggerPending(threadIdRef);
const draftTriggerAgentId = useDraftTriggerAgentId(threadIdRef);
const { data: accountData } = useGetEmailAccount();
const { data: categoriesData } = useGetEmailCategories();
const { mutate: archiveThread } = useSetThreadArchived(filtersRef);
const { mutate: trashThread } = useSetThreadTrashed(filtersRef);
const { mutate: starThread } = useSetThreadStarred(filtersRef);
const { mutate: setThreadRead } = useSetThreadRead();
const { mutateAsync: createDraft } = useCreateEmailDraft();
const { mutateAsync: discardDraft } = useDiscardEmailDraft();

// Refs
const expandedIds = ref<Set<string>>(new Set());
// Makes mark-read-on-open run only once per opened thread.
const markedReadThreadId = ref<string | null>(null);
const isStartingDraft = ref(false);
const draftPanel =
  useTemplateRef<InstanceType<typeof EmailDraftPanel>>('draftPanel');

// Computed
const thread = computed(() => data.value?.thread ?? null);
// The API returns oldest first. Only the render order is flipped.
const messages = computed(() => data.value?.messages ?? []);
const messagesNewestFirst = computed(() => [...messages.value].reverse());
const lastMessage = computed(() => messages.value.at(-1) ?? null);

// One non-terminal draft per thread, whether AI or user wrote it.
const activeDraft = computed(
  () =>
    draftsData.value?.drafts.find(
      (draft) => draft.status === 'generating' || draft.status === 'ready',
    ) ?? null,
);
const showsReplyAll = computed(() => {
  const ownEmail = accountData.value?.account?.email;
  if (!ownEmail || !lastMessage.value) return false;
  return canReplyAll(lastMessage.value, ownEmail);
});
const category = computed(
  () =>
    categoriesData.value?.categories.find(
      (candidate) => candidate.id === thread.value?.categoryId,
    ) ?? null,
);
const hasMessageCount = computed(() => messages.value.length > 1);

// Functions
function isExpanded(messageId: string): boolean {
  return expandedIds.value.has(messageId);
}

function toggleExpanded(messageId: string) {
  const next = new Set(expandedIds.value);
  if (next.has(messageId)) {
    next.delete(messageId);
  } else {
    next.add(messageId);
  }
  expandedIds.value = next;
}

// The view stays mounted across threads, so reset before the watcher below expands the latest message.
watch(
  () => props.threadId,
  () => {
    expandedIds.value = new Set();
  },
);

watch(
  lastMessage,
  (message) => {
    if (message && expandedIds.value.size === 0) {
      expandedIds.value = new Set([message.id]);
    }
  },
  { immediate: true },
);

// Explicit, not a GET side effect. Once per open, or marking unread would be undone at once.
watch(
  thread,
  (value) => {
    if (!value || markedReadThreadId.value === value.id) return;
    markedReadThreadId.value = value.id;
    if (value.isUnread) {
      setThreadRead({ threadId: value.id, read: true });
    }
  },
  { immediate: true },
);

async function focusExistingDraft() {
  await nextTick();
  draftPanel.value?.scrollIntoView();
}

// One active draft per thread: focus one of the same kind, else confirm discarding it.
async function startCompose(
  kind: Exclude<EmailDraftKind, 'new'>,
  options: { includeAllRecipients?: boolean } = {},
) {
  if (!lastMessage.value || !thread.value || isStartingDraft.value) return;

  if (activeDraft.value) {
    if (activeDraft.value.kind === kind) {
      await focusExistingDraft();
      return;
    }
    const confirmed = await confirm({
      title: t('email.thread.replaceDraft.title'),
      message: t(`email.thread.replaceDraft.${kind}.message`),
      confirmLabel: t(`email.thread.replaceDraft.${kind}.confirm`),
      cancelLabel: t('common.cancel'),
      variant: 'destructive',
    });
    if (!confirmed) return;
    await discardDraft({
      draftId: activeDraft.value.id,
      threadId: activeDraft.value.threadId,
    });
  }

  isStartingDraft.value = true;
  try {
    await createDraft({
      kind,
      threadId: thread.value.id,
      replyToMessageId: lastMessage.value.id,
      replyAll: options.includeAllRecipients,
    });
  } catch (error) {
    // 409: a draft appeared since the check above, so focus that one.
    if (extractConflictingDraft(error)) await focusExistingDraft();
  } finally {
    isStartingDraft.value = false;
  }
}

function backToList() {
  router.push({ path: '/mail', query: { ...router.currentRoute.value.query } });
}

function handleArchive() {
  if (!thread.value) return;
  archiveThread({ threadId: thread.value.id, archived: true });
  backToList();
}

function handleTrash() {
  if (!thread.value) return;
  const trashed = props.filters.folder !== 'trashed';
  trashThread({ threadId: thread.value.id, trashed });
  backToList();
}

function handleStar(starred: boolean) {
  if (!thread.value) return;
  starThread({ threadId: thread.value.id, starred });
}

// `read` is the opposite of `isUnread`, so the current `isUnread` is sent as is.
function handleToggleRead() {
  if (!thread.value) return;
  setThreadRead({ threadId: thread.value.id, read: thread.value.isUnread });
}
</script>

<template>
  <div class="flex min-h-0 min-w-0 flex-1 flex-col">
    <header class="flex h-topbar shrink-0 items-center gap-3 border-b px-6">
      <template v-if="!isLoading && !isError && thread">
        <EmailReplyActions
          v-if="lastMessage"
          :thread-id="thread.id"
          :last-message-id="lastMessage.id"
          :can-reply-all="showsReplyAll"
          :can-draft-reply="!activeDraft && !isDraftTriggerPending"
          :default-agent-id="accountData?.account?.defaultAgentId ?? null"
          :disabled="isStartingDraft"
          @forward="startCompose('forward')"
          @reply="startCompose('reply')"
          @reply-all="startCompose('reply', { includeAllRecipients: true })"
        />
        <EmailThreadHeaderActions
          class="ml-auto"
          :thread="thread"
          :is-trashed-folder="props.filters.folder === 'trashed'"
          @star="handleStar"
          @toggle-read="handleToggleRead"
          @archive="handleArchive"
          @trash="handleTrash"
        />
      </template>
    </header>
    <div v-if="isLoading" class="flex flex-1 items-center justify-center">
      <Spinner />
    </div>
    <p
      v-else-if="isError"
      class="flex flex-1 items-center justify-center text-sm text-destructive"
    >
      {{ t('email.thread.loadError') }}
    </p>
    <template v-else-if="thread">
      <div class="min-h-0 flex-1 overflow-y-auto px-8 pt-6 pb-8">
        <h2 class="text-title font-semibold wrap-break-word">
          {{ thread.subject || t('email.thread.noSubject') }}
        </h2>
        <div
          v-if="category || hasMessageCount"
          class="mt-2 flex items-center gap-2"
        >
          <EmailCategoryBadge v-if="category" :category="category" />
          <span
            v-if="hasMessageCount"
            class="text-caption text-muted-foreground"
          >
            {{ t('email.thread.messageCount', messages.length) }}
          </span>
        </div>
        <EmailDraftPanel
          v-if="activeDraft"
          :key="activeDraft.id"
          ref="draftPanel"
          class="mt-6"
          :draft="activeDraft"
          :refetch-draft="refetchDrafts"
        />
        <!-- Feedback until the worker has created the draft row the panel renders. -->
        <div
          v-else-if="isDraftTriggerPending"
          class="mt-6"
          :class="MAIL_DRAFT_PANEL_CLASS"
        >
          <EmailDraftWriting :agent-id="draftTriggerAgentId" />
        </div>
        <div class="mt-6">
          <EmailMessageItem
            v-for="message in messagesNewestFirst"
            :key="message.id"
            :message="message"
            :expanded="isExpanded(message.id)"
            @toggle-expand="toggleExpanded(message.id)"
          />
        </div>
      </div>
    </template>
  </div>
</template>
