<script setup lang="ts">
import { Badge } from '~/components/ui/badge';
import { useDateTimeFormat } from '~/composables/useDateTimeFormat';
import EmailRowAction from '~/features/email/components/EmailRowAction.vue';
import {
  formatParticipantList,
  MAIL_ROW_BUTTON_CLASS,
} from '~/features/email/lib/threads/email-display';
import type { EmailDraft } from '~/features/email/types';
import { firstToUpperCase } from '~/lib/utils';

const JUST_NOW_MS = 60_000;

// Props
const props = defineProps<{
  draft: EmailDraft;
  agentName: string;
  isActive: boolean;
}>();

// Emits
const emit = defineEmits<{
  open: [];
  discard: [];
}>();

// Composables
const { t } = useI18n();
const { formatRelative } = useDateTimeFormat();

// Computed
const isGenerating = computed(() => props.draft.status === 'generating');
const hasRecipients = computed(() => props.draft.to.length > 0);

// Functions
function updatedLabel(updatedAt: string) {
  const age = Date.now() - new Date(updatedAt).getTime();
  if (age < JUST_NOW_MS) return t('email.draftsFolder.justNow');
  return firstToUpperCase(formatRelative(updatedAt));
}
</script>

<template>
  <li
    class="group relative border-b"
    :class="props.isActive ? 'bg-selected' : 'hover:bg-surface-subtle'"
  >
    <button
      type="button"
      :class="MAIL_ROW_BUTTON_CLASS"
      :aria-current="props.isActive ? 'true' : undefined"
      @click="emit('open')"
    >
      <span class="flex h-5 items-center gap-2">
        <span
          class="min-w-0 flex-1 truncate text-body"
          :class="{ 'text-muted-foreground': !hasRecipients }"
        >
          {{
            hasRecipients
              ? formatParticipantList(props.draft.to)
              : t('email.draftsFolder.noRecipients')
          }}
        </span>
        <span
          class="shrink-0 text-caption text-muted-foreground"
          :class="{
            'group-hover:opacity-0 group-has-focus-visible:opacity-0':
              !isGenerating,
          }"
        >
          {{ updatedLabel(props.draft.updatedAt) }}
        </span>
      </span>
      <span class="block h-5 truncate text-body">
        {{ props.draft.subject || t('email.thread.noSubject') }}
      </span>
      <span class="block h-5 truncate text-small text-muted-foreground">
        {{
          isGenerating ? t('email.draftsFolder.draftingNote') : props.draft.text
        }}
      </span>
      <span class="mt-1.5 flex h-5.5 items-center">
        <Badge
          v-if="isGenerating"
          as="span"
          variant="agent"
          loading
          class="px-1.75"
        >
          {{ t('email.draftsFolder.drafting') }}
        </Badge>
        <Badge
          v-else-if="props.draft.origin === 'ai'"
          as="span"
          variant="agent"
          class="max-w-full px-1.75"
        >
          <Icon name="hugeicons:sparkles" class="size-3" />
          <span class="truncate">{{ props.agentName }}</span>
        </Badge>
        <Badge v-else as="span" variant="secondary" class="px-1.75">
          <Icon name="hugeicons:pencil-edit-02" class="size-3" />
          {{ t('email.draftsFolder.you') }}
        </Badge>
      </span>
    </button>
    <div
      v-if="!isGenerating"
      class="pointer-events-none absolute top-2.5 right-4 flex opacity-0 group-hover:pointer-events-auto group-hover:opacity-100 group-has-focus-visible:pointer-events-auto group-has-focus-visible:opacity-100"
    >
      <EmailRowAction
        :label="t('email.draft.discard')"
        icon="hugeicons:delete-02"
        @select="emit('discard')"
      />
    </div>
  </li>
</template>
