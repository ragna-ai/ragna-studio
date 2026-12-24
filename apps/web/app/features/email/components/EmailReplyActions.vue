<script setup lang="ts">
import { Button } from '~/components/ui/button';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '~/components/ui/tooltip';
import EmailDraftTriggerButton from '~/features/email/components/EmailDraftTriggerButton.vue';

interface ReplyAction {
  key: 'forward' | 'reply' | 'replyAll';
  label: string;
  icon: `hugeicons:${string}`;
}

// Props
const props = defineProps<{
  threadId: string;
  lastMessageId: string;
  canReplyAll: boolean;
  canDraftReply: boolean;
  defaultAgentId: string | null;
  disabled: boolean;
}>();

// Emits
const emit = defineEmits<{
  forward: [];
  reply: [];
  replyAll: [];
}>();

// Refs
const root = useTemplateRef<HTMLDivElement>('root');
const sizer = useTemplateRef<HTMLDivElement>('sizer');

// Composables
const { t } = useI18n();
// CSS can't ask whether text fits, so the fully labelled row is measured in a hidden copy.
const { width: availableWidth } = useElementSize(root);
const { width: labelledWidth } = useElementSize(sizer);

// Computed
const isCompact = computed(() => labelledWidth.value > availableWidth.value);
const actions = computed<ReplyAction[]>(() => {
  const all: ReplyAction[] = [
    {
      key: 'forward',
      label: t('email.message.forward'),
      icon: 'hugeicons:mail-send-01',
    },
    {
      key: 'reply',
      label: t('email.message.reply'),
      icon: 'hugeicons:mail-reply-01',
    },
    {
      key: 'replyAll',
      label: t('email.message.replyAll'),
      icon: 'hugeicons:mail-reply-all-01',
    },
  ];
  return all.filter((action) => action.key !== 'replyAll' || props.canReplyAll);
});

// Functions
function select(key: ReplyAction['key']) {
  switch (key) {
    case 'forward':
      emit('forward');
      break;
    case 'reply':
      emit('reply');
      break;
    case 'replyAll':
      emit('replyAll');
      break;
    default:
      throw new Error(`Unknown reply action: ${key satisfies never}`);
  }
}
</script>

<template>
  <div ref="root" class="relative flex min-w-0 flex-1 gap-2">
    <TooltipProvider :delay-duration="300">
      <Tooltip
        v-for="action in actions"
        :key="action.key"
        :disabled="!isCompact"
        ignore-non-keyboard-focus
      >
        <TooltipTrigger as-child>
          <Button
            type="button"
            variant="outline"
            :size="isCompact ? 'icon-sm' : 'sm'"
            :leading-icon="action.icon"
            :aria-label="isCompact ? action.label : undefined"
            :disabled="props.disabled"
            @click="select(action.key)"
          >
            <template v-if="!isCompact">{{ action.label }}</template>
          </Button>
        </TooltipTrigger>
        <TooltipContent side="bottom">{{ action.label }}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
    <EmailDraftTriggerButton
      v-if="props.canDraftReply"
      :thread-id="props.threadId"
      :reply-to-message-id="props.lastMessageId"
      :default-agent-id="props.defaultAgentId"
    />
    <div
      aria-hidden="true"
      inert
      class="invisible absolute size-0 overflow-hidden"
    >
      <div ref="sizer" class="flex w-max gap-2">
        <Button
          v-for="action in actions"
          :key="action.key"
          size="sm"
          variant="outline"
          :leading-icon="action.icon"
        >
          {{ action.label }}
        </Button>
        <Button
          v-if="props.canDraftReply"
          size="sm"
          leading-icon="hugeicons:sparkles"
        >
          {{ t('email.draft.trigger.button') }}
        </Button>
      </div>
    </div>
  </div>
</template>
