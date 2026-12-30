<script setup lang="ts">
import { Button } from '~/components/ui/button';
import ChatHistoryItemRow from '~/features/chat/components/ChatHistoryItem.vue';
import { useGetChatHistory } from '~/features/chat/composables/useChatApi';
import type { ChatHistoryItem } from '~/features/chat/composables/useChatApi';
import { groupChatsByRecency } from '~/features/chat/lib/chat-history-groups';
import type { ChatHistoryGroup } from '~/features/chat/lib/chat-history-groups';
import { useSidePanelStore } from '~/stores/sidepanel.store';

// Composables
const { t } = useI18n();
const route = useRoute();
const localePath = useLocalePath();
const sidePanel = useSidePanelStore();
const { data, isPending: isLoading } = useGetChatHistory();

// Refs
const search = ref('');

// Computed
const groups = computed<ChatHistoryGroup<ChatHistoryItem>[]>(() =>
  groupChatsByRecency(data.value?.chats ?? []),
);

// Functions
function isActiveChat(chatId: string): boolean {
  return route.params.chatId === chatId;
}

function openFullSearch() {
  const q = search.value.trim();
  navigateTo({
    path: localePath('/chat/search'),
    query: q ? { q, page: 1, limit: 10 } : {},
  });
}
</script>

<template>
  <div class="flex h-full flex-col">
    <div class="flex h-13 shrink-0 items-center gap-2 px-2">
      <h2 class="ml-2 min-w-0 flex-1 truncate text-body font-medium">
        {{ t('chat.history.paneTitle') }}
      </h2>
      <NuxtLinkLocale
        to="/chat"
        class="flex size-8 shrink-0 items-center justify-center rounded-md text-icon hover:bg-border"
        :title="t('chat.history.newChat')"
        :aria-label="t('chat.history.newChat')"
      >
        <Icon name="hugeicons:bubble-chat-add" class="size-4" />
      </NuxtLinkLocale>
      <Button
        variant="ghost"
        size="icon"
        class="text-icon hover:bg-border"
        :title="t('chat.history.collapse')"
        :aria-label="t('chat.history.collapse')"
        @click="sidePanel.close()"
      >
        <Icon name="hugeicons:panel-left-open" class="size-4" />
      </Button>
    </div>

    <div class="px-3 pb-2">
      <div
        class="flex h-8 items-center gap-1 rounded-md border bg-background pr-2.5 pl-1 focus-within:ring-2 focus-within:ring-ring"
      >
        <Button
          variant="ghost"
          size="icon-xs"
          class="shrink-0 text-icon"
          leading-icon="hugeicons:search-01"
          :aria-label="t('chat.history.search')"
          @click="openFullSearch"
        />
        <input
          v-model="search"
          type="search"
          class="min-w-0 flex-1 bg-transparent text-body outline-hidden placeholder:text-muted-foreground"
          :placeholder="t('chat.history.search')"
          :aria-label="t('chat.history.search')"
          @keydown.enter.prevent="openFullSearch"
        />
      </div>
    </div>

    <div v-if="isLoading" class="flex flex-col gap-3 px-4 py-3">
      <div
        v-for="n in 6"
        :key="n"
        class="h-4 w-full animate-pulse rounded bg-border"
      />
    </div>

    <p
      v-else-if="groups.length === 0"
      class="px-4 py-3 text-small text-muted-foreground"
    >
      {{ t('chat.history.empty') }}
    </p>

    <div
      v-else
      class="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-2 pb-2 *:shrink-0"
    >
      <template v-for="group in groups" :key="group.key">
        <div
          class="flex h-8 shrink-0 items-end px-2 pb-1.5 text-caption font-medium text-muted-foreground"
        >
          {{ t(`chat.history.groups.${group.key}`) }}
        </div>
        <ChatHistoryItemRow
          v-for="chat in group.chats"
          :key="chat.id"
          :chat="chat"
          :active="isActiveChat(chat.id)"
        />
      </template>
    </div>
  </div>
</template>
