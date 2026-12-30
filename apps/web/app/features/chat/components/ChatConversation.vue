<script setup lang="ts">
import { Loader } from '@/components/ai-elements/loader';
import { Shimmer } from '@/components/ai-elements/shimmer';
import { useChat } from '@ai-sdk/vue';
import { useQueryClient } from '@tanstack/vue-query';
import {
  lastAssistantMessageIsCompleteWithApprovalResponses,
  lastAssistantMessageIsCompleteWithToolCalls,
} from 'ai';
import type { FileUIPart, UIMessage } from 'ai';
import { Button } from '~/components/ui/button';
import { toast } from '~/lib/toast';
import ChatAgentSelect from '~/features/chat/components/ChatAgentSelect.vue';
import ChatAgentTools from '~/features/chat/components/ChatAgentTools.vue';
import ChatInput from '~/features/chat/components/ChatInput.vue';
import ChatMessage from '~/features/chat/components/ChatMessage.vue';
import ChatNoAgentState from '~/features/chat/components/ChatNoAgentState.vue';
import ChatRecentChats from '~/features/chat/components/ChatRecentChats.vue';
import ChatWelcome from '~/features/chat/components/ChatWelcome.vue';
import { useChatAgentSelection } from '~/features/chat/composables/useChatAgentSelection';
import {
  chatKeys,
  useCreateChat,
} from '~/features/chat/composables/useChatApi';
import type {
  ChatAttachment,
  ChatHistoryResponse,
  ChatResponse,
} from '~/features/chat/composables/useChatApi';
import {
  hasVisibleContent,
  isSavedStoppedReply,
} from '~/features/chat/lib/is-stopped-reply';
import { useChatAttachments } from '~/features/chat/composables/useChatAttachments';
import { WebSocketChatTransport } from '~/features/chat/lib/WebSocketChatTransport';
import type { ChatAgent, ToolApprovalDecision } from '~/features/chat/types';
import { useInvalidateCreditBalance } from '~/features/credit/composables/useCreditApi';
import { homeOverviewKey } from '~/features/home/composables/useHomeOverview';
import { getProblemType, toErrorMessage } from '~/lib/api-error';
import { createPrimaryId } from '~/lib/utils';

// Props
interface Props {
  chatId?: string;
  agent?: ChatAgent;
  initialMessages?: UIMessage[];
}

const props = defineProps<Props>();

// Emits
const emit = defineEmits<{
  created: [chatId: string];
  titlePending: [isPending: boolean];
}>();

// Refs
const conversationRef = useTemplateRef<HTMLDivElement>('conversationRef');
const chatInputRef =
  useTemplateRef<InstanceType<typeof ChatInput>>('chatInputRef');
const chatId = ref(props.chatId ?? null);
const startedAsNewChat = !props.chatId;
const isTitlePending = ref(false);
const inputText = ref('');

// Composables
const { t } = useI18n();
const { mutateAsync: createNewChat } = useCreateChat();
const invalidateCreditBalance = useInvalidateCreditBalance();
const queryClient = useQueryClient();
const workspaceId = useActiveWorkspaceId();
const chatAttachments = useChatAttachments(ensureChat);
const newChatAgent = useChatAgentSelection();
const { isOverDropZone } = useDropZone(conversationRef, {
  multiple: true,
  onDrop: (files) => {
    if (files) chatAttachments.handleFiles(files);
  },
});

// Computed
const initialMessages = props.initialMessages
  ? structuredClone(toRaw(props.initialMessages))
  : undefined;

// An opened chat shows its own agent. A new chat offers the workspace agents
// until it is created, then keeps showing the chosen one, locked.
const agentOptions = computed(() =>
  props.agent ? [props.agent] : newChatAgent.agents.value,
);
const selectedAgentId = computed(
  () => props.agent?.id ?? newChatAgent.selectedAgentId.value,
);
const isAgentLocked = computed(() => chatId.value !== null);
const showNoAgentState = computed(
  () => !props.agent && newChatAgent.hasNoAgents.value,
);
const selectedAgent = computed(() =>
  agentOptions.value.find((agent) => agent.id === selectedAgentId.value),
);
const selectedAgentName = computed(() => selectedAgent.value?.name);
const isSendDisabled = computed(() => selectedAgentId.value === null);
const selectedAgentToolIds = computed(
  () =>
    newChatAgent.agents.value
      .find((agent) => agent.id === selectedAgentId.value)
      ?.toolGrants?.map((grant) => grant.id) ?? [],
);

// The imageGen/videoGen tools write a transient `data-imageGen` /
// `data-videoGen` chunk the moment generation starts. Transient chunks never
// land in message.parts (ai's stream reducer routes them straight to
// `onData` and drops them), so this is the only place they're observable,
// display-only, never persisted.
type ActiveGeneration = {
  kind: 'imageGen' | 'videoGen';
  prompt: string;
};

function extractGenerationPrompt(data: unknown): string {
  return (data as { prompt?: string } | undefined)?.prompt ?? '';
}

// Set by onData below, latest generation wins. Read through the
// `activeGeneration` computed, which is what actually clears it.
const lastGenerationEvent = ref<ActiveGeneration | null>(null);

// The saved message only carries its stopped mark after a reload, so the
// reply stopped in this session is remembered by id.
const liveStoppedMessageId = ref<string | null>(null);

const isSubscribed = ref(false);
// Set once a chat run was lost or a resume check found none. Together with an
// unanswered last user message it means the reply was interrupted.
const hasNoRunningChatRun = ref(false);
const chatTransport = new WebSocketChatTransport(() => chatId.value, {
  onSubscribedChange: (subscribed) => {
    isSubscribed.value = subscribed;
  },
  onRunLost: reloadSavedMessages,
  // The run may have finished after the messages were loaded.
  onNoRunToResume: () => {
    if (messages.value.at(-1)?.role === 'user') reloadSavedMessages();
  },
});

const {
  messages,
  sendMessage,
  regenerate,
  resumeStream,
  addToolApprovalResponse,
  status,
  error,
  stop,
} = useChat({
  messages: initialMessages,
  generateId: createPrimaryId,
  // Continue after tool results and after the user answered every approval.
  sendAutomaticallyWhen: ({ messages: current }) =>
    lastAssistantMessageIsCompleteWithToolCalls({ messages: current }) ||
    lastAssistantMessageIsCompleteWithApprovalResponses({
      messages: current,
    }),
  transport: chatTransport,
  onData: (dataPart) => {
    switch (dataPart.type) {
      case 'data-imageGen':
        lastGenerationEvent.value = {
          kind: 'imageGen',
          prompt: extractGenerationPrompt(dataPart.data),
        };
        break;
      case 'data-videoGen':
        lastGenerationEvent.value = {
          kind: 'videoGen',
          prompt: extractGenerationPrompt(dataPart.data),
        };
        break;
      case 'data-chatTitle':
        isTitlePending.value = false;
        applyGeneratedTitle((dataPart.data as { title: string }).title);
        break;
      default:
        // TODO: check if we should clear lastGenerationEvent.value here when a non-gen data part arrives.
        break;
    }
  },
  // A turn that wasn't aborted just settled a charge server-side,
  // so the cached balance is stale, and the chat is now the most recently
  // active one in the chat lists.
  // Aborted turns charge nothing (onEnd's early return on `isAborted`), so
  // there's nothing new to fetch.
  onFinish: ({ isAbort }) => {
    isTitlePending.value = false;
    if (isAbort) {
      const lastMessage = messages.value.at(-1);
      if (lastMessage?.role === 'assistant') {
        liveStoppedMessageId.value = lastMessage.id;
      }
      return;
    }
    invalidateCreditBalance();
    queryClient.invalidateQueries({ queryKey: chatKeys.all(workspaceId) });
    refreshNuxtData(homeOverviewKey(workspaceId.value));
  },
  // Out of credits also gets a toast; every other error is rendered
  // inline below.
  onError: (streamError) => {
    isTitlePending.value = false;
    if (getProblemType(streamError) === 'out-of-credits') {
      toast.error(t('credit.outOfCredits'));
    }
  },
});

const isNewChatEmpty = computed(
  () =>
    startedAsNewChat && messages.value.length === 0 && !showNoAgentState.value,
);

const isBusy = computed(
  () => status.value === 'submitted' || status.value === 'streaming',
);

// Derived, not mutated directly: clears itself once the stream leaves
// 'streaming' (finish, error, abort) or once the matching tool part
// resolves, so the indicator never lingers next to an already-rendered
// result. Doesn't distinguish multiple same-kind calls in one turn, an edge
// case rare enough to skip for v1.
const activeGeneration = computed<ActiveGeneration | null>(() => {
  const generation = lastGenerationEvent.value;
  if (!generation || status.value !== 'streaming') return null;

  const last = messages.value.at(-1);
  if (last?.role !== 'assistant') return generation;

  const toolType = `tool-${generation.kind}`;
  const hasResolved = last.parts.some(
    (part) =>
      part.type === toolType &&
      'state' in part &&
      (part.state === 'output-available' || part.state === 'output-error'),
  );

  return hasResolved ? null : generation;
});

// A reply stopped before anything showed leaves only the user's message.
const shownMessages = computed(() =>
  messages.value.filter(
    (message) =>
      message.role !== 'assistant' ||
      hasVisibleContent(message) ||
      !(
        message.id === liveStoppedMessageId.value ||
        isSavedStoppedReply(message)
      ),
  ),
);

const isReplyInterrupted = computed(
  () =>
    hasNoRunningChatRun.value &&
    !isBusy.value &&
    messages.value.at(-1)?.role === 'user',
);

watch(isTitlePending, (isPending) => emit('titlePending', isPending));
watch(isBusy, (busy) => {
  if (busy) hasNoRunningChatRun.value = false;
});

onMounted(() => {
  if (props.chatId) resumeStream();
});

// Functions
function onAgentSelect(agentId: string) {
  newChatAgent.selectAgent(agentId);
  chatInputRef.value?.focus();
}

// Chat creation is lazy: the first attachment or the first sent message is
// what actually creates the chat. Both the attachments composable and
// handleSubmit below call this, and it's a no-op once chatId is set.
async function ensureChat(): Promise<string> {
  if (chatId.value) return chatId.value;

  const agentId = selectedAgentId.value;
  if (!agentId) throw createError({ statusMessage: 'Select an agent first' });

  const created = await createNewChat({ agentId });
  if (!created.chat) {
    throw createError({ statusMessage: 'Failed to create chat' });
  }
  chatId.value = created.chat.id;
  emit('created', created.chat.id);
  return chatId.value;
}

// The detail entry feeds the top bar and the tab title. The chat lists show
// the title straight away instead of waiting for the refetch.
function applyGeneratedTitle(title: string) {
  const currentChatId = chatId.value;
  if (!currentChatId) return;

  queryClient.setQueryData<ChatResponse>(
    chatKeys.detail(workspaceId, currentChatId),
    (cached) => cached && { ...cached, chat: { ...cached.chat, title } },
  );
  const withTitle = (cached?: ChatHistoryResponse) =>
    cached && {
      ...cached,
      chats: cached.chats.map((item) =>
        item.id === currentChatId ? { ...item, title } : item,
      ),
    };
  queryClient.setQueryData<ChatHistoryResponse>(
    chatKeys.history(workspaceId),
    withTitle,
  );
  queryClient.setQueryData<ChatHistoryResponse>(
    chatKeys.recent(workspaceId),
    withTitle,
  );
}

// The server no longer holds the chat run, so what it saved is the truth.
async function reloadSavedMessages() {
  const currentChatId = chatId.value;
  if (!currentChatId) return;

  const queryKey = chatKeys.detail(workspaceId, currentChatId);
  await queryClient.refetchQueries({ queryKey, exact: true });
  const saved = queryClient.getQueryData<ChatResponse>(queryKey)?.chat.messages;
  if (saved) messages.value = structuredClone(toRaw(saved));
  liveStoppedMessageId.value = null;
  hasNoRunningChatRun.value = true;
}

function retryInterruptedReply() {
  regenerate();
}

function answerApproval(decision: ToolApprovalDecision) {
  addToolApprovalResponse({ id: decision.id, approved: decision.approved });
}

function toFilePart(attachment: ChatAttachment): FileUIPart {
  return {
    type: 'file',
    mediaType: attachment.mediaType,
    url: attachment.url,
    filename: attachment.filename,
  };
}

async function handleSubmit(text: string) {
  // if text is empty or whitespace, don't send it
  if (!text || text.trim().length === 0) return;

  try {
    await ensureChat();
  } catch {
    return;
  }

  const files = chatAttachments.finishedAttachments.value.map(toFilePart);
  chatAttachments.clear();
  isTitlePending.value = startedAsNewChat && messages.value.length === 0;
  sendMessage({ text, files: files.length > 0 ? files : undefined });
}
</script>

<template>
  <div
    ref="conversationRef"
    class="relative flex h-full w-full flex-col"
    :class="{ 'overflow-y-auto pt-16 pb-10': isNewChatEmpty }"
  >
    <!-- Drag-n-drop overlay, covers the whole conversation while dragging -->
    <div
      v-if="isOverDropZone"
      class="pointer-events-none absolute inset-0 z-50 flex items-center justify-center rounded-xl border-2 border-dashed border-primary bg-background/80 backdrop-blur-sm"
    >
      <p class="text-body font-medium text-primary">
        {{ $t('chat.attachment.dropHint') }}
      </p>
    </div>
    <div
      v-if="showNoAgentState"
      class="flex flex-1 items-center justify-center p-4"
    >
      <ChatNoAgentState @created="newChatAgent.addAndSelectAgent" />
    </div>
    <div v-else-if="isNewChatEmpty" class="px-page">
      <ChatWelcome class="mx-auto mb-7 max-w-3xl" />
    </div>
    <MessageScrollerProvider
      v-else
      auto-scroll
      default-scroll-position="last-anchor"
    >
      <MessageScroller>
        <div
          class="pointer-events-none absolute inset-x-0 top-0 z-10 h-px bg-border opacity-0 group-data-[scrollable~=start]/message-scroller:opacity-100"
          aria-hidden="true"
        />
        <MessageScrollerViewport class="px-page">
          <MessageScrollerContent
            :aria-busy="isBusy"
            class="mx-auto max-w-3xl py-6"
          >
            <MessageScrollerItem
              v-for="(message, index) in shownMessages"
              :key="message.id"
              :message-id="message.id"
              :scroll-anchor="message.role === 'user'"
              class="-m-1 p-1"
            >
              <!-- Message -->
              <ChatMessage
                v-if="chatId"
                :key="message.id"
                :message="message"
                :chat-id="chatId"
                :agent="selectedAgent"
                :is-last="index === shownMessages.length - 1"
                :is-streaming="isBusy && index === shownMessages.length - 1"
                :is-stopped-live="message.id === liveStoppedMessageId"
                @approval-response="answerApproval"
              />
              <!-- end chat message -->
            </MessageScrollerItem>
            <!-- Generating image/video -->
            <Shimmer v-if="activeGeneration" class="text-small text-agent">
              {{
                $t(`agent.tool.${activeGeneration.kind}.generating`, {
                  prompt: activeGeneration.prompt,
                })
              }}
            </Shimmer>
            <!-- Loading -->
            <div v-else-if="isSubscribed" class="flex items-center gap-2">
              <Loader class="text-agent" />
            </div>
            <p v-if="error" class="text-small text-status-danger-fg">
              {{ toErrorMessage(error, t('chat.conversation.errors.generic')) }}
            </p>
            <div
              v-if="isReplyInterrupted"
              role="status"
              class="flex items-center gap-2 text-small text-status-warn-fg"
            >
              <Icon name="hugeicons:alert-02" class="size-4" />
              <span>{{ $t('chat.conversation.interrupted.title') }}</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                @click="retryInterruptedReply"
              >
                {{ $t('chat.conversation.interrupted.retry') }}
              </Button>
            </div>
          </MessageScrollerContent>
        </MessageScrollerViewport>
        <MessageScrollerButton direction="end" />
      </MessageScroller>
    </MessageScrollerProvider>

    <!-- input -->
    <div class="px-page" :class="{ 'pt-2 pb-4': !isNewChatEmpty }">
      <div class="mx-auto w-full max-w-3xl">
        <ChatInput
          ref="chatInputRef"
          v-model="inputText"
          :items="chatAttachments.items.value"
          :status="status"
          :is-busy="isBusy"
          :is-send-disabled="isSendDisabled"
          :is-empty="isNewChatEmpty"
          :agent-name="selectedAgentName"
          @submit="handleSubmit"
          @stop="stop"
          @files="chatAttachments.handleFiles"
          @retry="chatAttachments.retry"
          @remove="chatAttachments.remove"
        >
          <template #toolbar-start>
            <ChatAgentTools
              :tool-ids="selectedAgentToolIds"
              :agent-id="selectedAgentId"
              :agent-name="selectedAgentName"
            />
          </template>
          <template #toolbar-end>
            <ChatAgentSelect
              :agents="agentOptions"
              :selected-agent-id="selectedAgentId"
              :disabled="isAgentLocked"
              @select="onAgentSelect"
            />
          </template>
        </ChatInput>
      </div>
    </div>
    <div v-if="isNewChatEmpty" class="mt-10 px-page">
      <ChatRecentChats class="mx-auto max-w-3xl" />
    </div>
  </div>
</template>
