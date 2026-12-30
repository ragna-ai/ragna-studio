<script setup lang="ts">
import { Shimmer } from '~/components/ai-elements/shimmer';
import ChatAgentChip from '~/features/chat/components/ChatAgentChip.vue';
import ChatConversation from '~/features/chat/components/ChatConversation.vue';
import ChatHistoryToggle from '~/features/chat/components/ChatHistoryToggle.vue';
import ChatTitleLabel from '~/features/chat/components/ChatTitleLabel.vue';
import { useGetChat } from '~/features/chat/composables/useChatApi';
import { createPrimaryId } from '~/lib/utils';
import { useSidePanelStore } from '~/stores/sidepanel.store';

// One page for both routes: a new chat gets its address mid-stream, and a remount would lose the reply.
definePageMeta({
  key: false,
  validate: (route) => hasValidOptionalChatId(route.params),
});

const route = useRoute();
const router = useRouter();
const routeChatId = computed(() => route.params.chatId?.toString());

// Refs
// The chat this page created itself. Its conversation stays mounted on the route switch.
const adoptedChatId = ref<string | null>(null);
const conversationKey = ref(createPrimaryId());
const isTitlePending = ref(false);

// Composables
const sidePanel = useSidePanelStore();
const { t } = useI18n();
const queryChatId = computed(
  () => routeChatId.value ?? adoptedChatId.value ?? '',
);
const { data, isLoading, error: chatError } = useGetChat(queryChatId);

// Computed
const chat = computed(() =>
  data.value?.chat.id === queryChatId.value ? data.value.chat : undefined,
);
const isNewChat = computed(() => !routeChatId.value && !adoptedChatId.value);
const showConversation = computed(
  () =>
    isNewChat.value ||
    !!chat.value ||
    adoptedChatId.value === queryChatId.value,
);
const isHistoryOpen = computed(() => sidePanel.view === 'chat-history');
const crumbs = computed<PageCrumb[]>(() => [
  {
    label: isTitlePending.value
      ? t('chat.newChat')
      : (chat.value?.title ??
        (isNewChat.value || adoptedChatId.value ? t('chat.newChat') : '')),
  },
]);

useHead({
  title: () => chat.value?.title ?? t('chat.conversation.title'),
});

// Shows the loading state only after 500ms, to prevent flicker.
const loadingTakesLonger = ref(false);
watch(
  () => isLoading.value,
  (newIsLoading) => {
    if (newIsLoading) {
      const timeout = setTimeout(() => {
        if (isLoading.value) {
          loadingTakesLonger.value = true;
        }
      }, 500);
      onScopeDispose(() => clearTimeout(timeout));
    } else {
      loadingTakesLonger.value = false;
    }
  },
  { immediate: true },
);

// Our own replace to the adopted chat keeps the conversation. Any other navigation remounts it.
watch(routeChatId, (next) => {
  if (next && next === adoptedChatId.value) return;
  adoptedChatId.value = null;
  isTitlePending.value = false;
  conversationKey.value = createPrimaryId();
});

// Functions
function onCreated(createdChatId: string) {
  if (routeChatId.value) return;
  adoptedChatId.value = createdChatId;
  router.replace(`/chat/${createdChatId}`);
}
</script>

<template>
  <PagePanel>
    <template #header>
      <NavTopBar>
        <template v-if="!isHistoryOpen" #left>
          <ChatHistoryToggle />
          <div class="h-4 w-px shrink-0 bg-border" aria-hidden="true" />
        </template>
        <NavBreadcrumb :crumbs="crumbs">
          <template #current="{ label }">
            <ChatTitleLabel :label="label" :is-pending="isTitlePending" />
          </template>
        </NavBreadcrumb>
        <template #right>
          <ChatAgentChip v-if="chat" :agent="chat.agent" />
        </template>
      </NavTopBar>
    </template>
    <ChatConversation
      v-if="showConversation"
      :key="conversationKey"
      :chatId="chat?.id ?? adoptedChatId ?? undefined"
      :agent="chat?.agent"
      :initialMessages="chat?.messages ?? []"
      @created="onCreated"
      @title-pending="isTitlePending = $event"
    />
    <div
      v-else-if="chatError"
      class="flex h-full w-full items-center justify-center"
    >
      <p class="text-small text-muted-foreground">
        {{ chatError.message || t('chat.view.loadError') }}
      </p>
    </div>
    <div
      v-else-if="loadingTakesLonger"
      class="flex h-full w-full items-center justify-center"
    >
      <Shimmer class="h-6 w-48"> {{ t('chat.view.loading') }} </Shimmer>
    </div>
  </PagePanel>
</template>
