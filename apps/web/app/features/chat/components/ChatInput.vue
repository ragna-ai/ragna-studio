<script setup lang="ts">
// Imports
import { PromptInputSubmit } from '@/components/ai-elements/prompt-input';
import type { ChatStatus } from 'ai';
import { Textarea } from '~/components/ui/textarea';
import { cn } from '~/lib/utils';
import ChatAddMenu from '~/features/chat/components/ChatAddMenu.vue';
import ChatPendingAttachment from '~/features/chat/components/ChatPendingAttachment.vue';
import type { PendingAttachment } from '~/features/chat/composables/useChatAttachments';
import { CHAT_ATTACHMENT_ACCEPT } from '~/features/chat/lib/attachment-mime';
import { chatInputActionFor } from '~/features/chat/lib/chat-input-action';
import type {
  ChatInputAction,
  ChatInputTrigger,
} from '~/features/chat/lib/chat-input-action';
import { filesToAttachFromPaste } from '~/features/chat/lib/pasted-files';

const SUBMIT_ICON: Record<ChatStatus, string> = {
  ready: 'hugeicons:arrow-up-02',
  submitted: 'hugeicons:loading-03',
  streaming: 'hugeicons:stop',
  error: 'hugeicons:cancel-01',
};

// Props
interface ChatInputProps {
  items: PendingAttachment[];
  status: ChatStatus;
  isBusy: boolean;
  isSendDisabled?: boolean;
  isEmpty?: boolean;
  agentName?: string;
}

const props = defineProps<ChatInputProps>();

// Emits
const emit = defineEmits<{
  submit: [text: string];
  stop: [];
  files: [files: File[]];
  retry: [id: string];
  remove: [id: string];
}>();

// Refs
const text = defineModel<string>({ required: true });
const containerRef = useTemplateRef<HTMLDivElement>('containerRef');
let busySince: number | null = null;

// Composables
const { t } = useI18n();
const { open: openFilePicker, onChange: onFilesPicked } = useFileDialog({
  multiple: true,
  accept: CHAT_ATTACHMENT_ACCEPT,
  reset: true,
});

// Computed
const hasFinishedAttachment = computed(() =>
  props.items.some((item) => item.status === 'done'),
);
const isUploading = computed(() =>
  props.items.some((item) => item.status === 'uploading'),
);
// Text or a finished upload is enough to send; an in-flight upload blocks
// it, so the outgoing message never references an attachment that doesn't
// exist yet.
const canSubmit = computed(
  () =>
    !props.isSendDisabled &&
    (text.value.trim().length > 0 || hasFinishedAttachment.value) &&
    !isUploading.value,
);

const placeholder = computed(() => {
  if (props.isSendDisabled) return t('chat.input.chooseAgent');
  if (!props.agentName) return t('chat.input.placeholder');
  const key = props.isEmpty ? 'chat.input.askAgent' : 'chat.input.replyToAgent';
  return t(key, { agent: props.agentName });
});
const submitLabel = computed(() =>
  props.isBusy ? t('chat.input.stop') : t('chat.input.send'),
);
const submitIcon = computed(() => SUBMIT_ICON[props.status]);
const submitIconClass = computed(() =>
  props.status === 'submitted' ? 'size-4 animate-spin' : 'size-4',
);

// Functions
function focus() {
  containerRef.value?.querySelector('textarea')?.focus();
}

function onPaste(event: ClipboardEvent) {
  const clipboard = event.clipboardData;
  if (!clipboard || clipboard.files.length === 0) return;
  const files = filesToAttachFromPaste(
    Array.from(clipboard.files),
    clipboard.getData('text/html'),
  );
  if (files.length > 0) emit('files', files);
}

function sendAndClearText() {
  if (!canSubmit.value) return;
  const trimmedText = text.value.trim();
  text.value = '';
  emit('submit', trimmedText);
}

function sendOrStop(trigger: ChatInputTrigger): ChatInputAction {
  const msSinceBusy =
    busySince === null ? Infinity : performance.now() - busySince;
  const action = chatInputActionFor(trigger, {
    isBusy: props.isBusy,
    msSinceBusy,
  });
  if (action === 'send') sendAndClearText();
  if (action === 'stop') emit('stop');
  return action;
}

function onEnter() {
  sendOrStop({ kind: 'enter' });
}

function onEscape(event: KeyboardEvent) {
  if (sendOrStop({ kind: 'escape' }) === 'stop') event.preventDefault();
}

function onSendOrStopClick(event: MouseEvent) {
  sendOrStop({ kind: 'button', clickCount: event.detail });
}

watch(
  () => props.isBusy,
  (isBusy) => {
    busySince = isBusy ? performance.now() : null;
  },
  { immediate: true },
);

// Hooks
defineExpose({ focus });

onFilesPicked((fileList) => {
  if (fileList) emit('files', Array.from(fileList));
});

onMounted(() => {
  containerRef.value?.querySelector('textarea')?.focus();
});
</script>

<template>
  <form class="w-full" @submit.prevent>
    <div
      ref="containerRef"
      class="flex flex-col gap-2 rounded-xl border bg-background px-2.5 pt-4 pb-2.5 shadow-xs focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2"
    >
      <div v-if="items.length > 0" class="flex flex-wrap gap-2">
        <ChatPendingAttachment
          v-for="item in items"
          :key="item.id"
          :item="item"
          @retry="emit('retry', $event)"
          @remove="emit('remove', $event)"
        />
      </div>

      <Textarea
        v-model="text"
        :placeholder="placeholder"
        :disabled="isSendDisabled"
        name="message"
        :class="
          cn(
            'max-h-48 min-h-7 resize-none overflow-y-auto rounded-none border-0 bg-transparent px-1.5 py-0 text-chat shadow-none focus-visible:ring-0 focus-visible:ring-offset-0 md:text-chat dark:bg-transparent',
            isEmpty && 'min-h-14',
          )
        "
        @keydown.enter.exact.prevent="onEnter"
        @keydown.escape="onEscape"
        @paste="onPaste"
      />

      <div class="flex h-8 items-center gap-0.5">
        <ChatAddMenu @add-files="openFilePicker()" />
        <slot name="toolbar-start" />
        <div class="ml-auto flex items-center gap-0.5">
          <slot name="toolbar-end" />
          <PromptInputSubmit
            :status="status"
            :disabled="!isBusy && !canSubmit"
            :aria-label="submitLabel"
            class="ml-0.5 size-8 rounded-md"
            @click.prevent="onSendOrStopClick"
          >
            <Icon :name="submitIcon" :class="submitIconClass" />
          </PromptInputSubmit>
        </div>
      </div>
    </div>
  </form>
</template>
