<script setup lang="ts">
import { Badge } from '~/components/ui/badge';
import { Checkbox } from '~/components/ui/checkbox';
import { useDateTimeFormat } from '~/composables/useDateTimeFormat';
import EmailCategoryBadge from '~/features/email/components/EmailCategoryBadge.vue';
import EmailRowAction from '~/features/email/components/EmailRowAction.vue';
import {
  MAIL_ROW_BUTTON_CLASS,
  threadSender,
  type ResultFolder,
} from '~/features/email/lib/email-display';
import type {
  EmailCategory,
  EmailDraft,
  EmailThreadSummary,
} from '~/features/email/types';

// Props
const props = defineProps<{
  thread: EmailThreadSummary;
  category: EmailCategory | null;
  /** The thread's active draft, if any. */
  draft: EmailDraft | null;
  /** Only set on search results outside the inbox. */
  folderTag: ResultFolder | null;
  ownEmail: string;
  isActive: boolean;
  isTrashedFolder: boolean;
  isSelected: boolean;
  /** Any thread is selected, so every row keeps its checkbox. */
  selectionActive: boolean;
}>();

// Emits
const emit = defineEmits<{
  open: [];
  archive: [];
  trash: [boolean];
  star: [boolean];
  toggleRead: [];
  toggleSelect: [];
}>();

// Composables
const { t } = useI18n();
const { formatListTime } = useDateTimeFormat();

// Computed
const senderLabel = computed(() => {
  const { name, includesMe } = threadSender(
    props.thread.participants,
    props.ownEmail,
  );
  if (!name) return t('email.thread.unknownSender');
  return includesMe ? t('email.thread.senderAndMe', { name }) : name;
});
const hasLabelLine = computed(
  () => !!props.category || !!props.draft || !!props.folderTag,
);
const readAction = computed<{ label: string; icon: `hugeicons:${string}` }>(
  () =>
    props.thread.isUnread
      ? {
          label: t('email.thread.actions.markRead'),
          icon: 'hugeicons:mail-open-01',
        }
      : {
          label: t('email.thread.actions.markUnread'),
          icon: 'hugeicons:mail-01',
        },
);
</script>

<template>
  <li
    class="group relative border-b"
    :class="props.isActive ? 'bg-selected' : 'hover:bg-surface-subtle'"
  >
    <span
      v-if="props.thread.isUnread && !props.selectionActive"
      aria-hidden="true"
      class="pointer-events-none absolute top-4.75 left-3.25 size-1.5 rounded-full bg-foreground group-hover:hidden group-has-focus-visible:hidden"
    />
    <Checkbox
      :model-value="props.isSelected"
      :aria-label="t('email.thread.actions.select')"
      class="absolute top-3.5 left-2 rounded-sm bg-background"
      :class="{
        'pointer-events-none opacity-0 group-hover:pointer-events-auto group-hover:opacity-100 group-has-focus-visible:pointer-events-auto group-has-focus-visible:opacity-100':
          !props.selectionActive,
      }"
      @update:model-value="emit('toggleSelect')"
    >
      <Icon name="hugeicons:tick-02" class="size-3" />
    </Checkbox>
    <button
      type="button"
      :class="MAIL_ROW_BUTTON_CLASS"
      :aria-current="props.isActive ? 'true' : undefined"
      @click="emit('open')"
    >
      <span v-if="props.thread.isUnread" class="sr-only">
        {{ t('email.thread.filters.unread') }}
      </span>
      <span class="flex h-5 items-center gap-2">
        <span class="flex min-w-0 flex-1 items-center gap-1">
          <span
            class="truncate text-body"
            :class="{ 'font-semibold': props.thread.isUnread }"
          >
            {{ senderLabel }}
          </span>
          <span
            v-if="props.thread.messageCount > 1"
            class="text-caption text-muted-foreground"
          >
            {{ props.thread.messageCount }}
          </span>
        </span>
        <!-- Makes room for the row actions, which cover this spot. -->
        <span
          class="flex shrink-0 items-center justify-end gap-1 text-caption text-muted-foreground group-hover:w-25.5 group-hover:opacity-0 group-has-focus-visible:w-25.5 group-has-focus-visible:opacity-0"
        >
          <template v-if="props.thread.isStarred">
            <Icon name="hugeicons:star" class="size-3 text-status-warn" />
            <span class="sr-only">{{ t('email.thread.filters.starred') }}</span>
          </template>
          <span v-if="props.thread.lastMessageAt">
            {{ formatListTime(props.thread.lastMessageAt) }}
          </span>
        </span>
      </span>
      <span
        class="block h-5 truncate text-body"
        :class="{ 'font-semibold': props.thread.isUnread }"
      >
        {{ props.thread.subject || t('email.thread.noSubject') }}
      </span>
      <span class="block h-5 truncate text-small text-muted-foreground">
        {{ props.thread.snippet }}
      </span>
      <span v-if="hasLabelLine" class="mt-1.5 flex h-5.5 items-center gap-1">
        <EmailCategoryBadge v-if="props.category" :category="props.category" />
        <Badge
          v-if="props.draft?.origin === 'ai'"
          as="span"
          variant="agent"
          class="px-1.75"
        >
          <Icon name="hugeicons:sparkles" class="size-3" />
          {{ t('email.thread.draftBadge') }}
        </Badge>
        <Badge
          v-else-if="props.draft"
          as="span"
          variant="outline"
          class="h-5.5 px-1.75 py-0 text-caption"
        >
          {{ t('email.thread.draftBadge') }}
        </Badge>
        <Badge
          v-if="props.folderTag"
          as="span"
          variant="secondary"
          class="rounded-sm px-1.75 font-normal text-chip-foreground"
        >
          {{ t(`email.folder.${props.folderTag}`) }}
        </Badge>
      </span>
    </button>
    <div
      class="pointer-events-none absolute top-2.5 right-4 flex gap-0.5 opacity-0 group-hover:pointer-events-auto group-hover:opacity-100 group-has-focus-visible:pointer-events-auto group-has-focus-visible:opacity-100"
    >
      <EmailRowAction
        :label="t('email.thread.actions.toggleStar')"
        icon="hugeicons:star"
        :icon-class="props.thread.isStarred ? 'text-status-warn' : undefined"
        :pressed="props.thread.isStarred"
        @select="emit('star', !props.thread.isStarred)"
      />
      <EmailRowAction
        :label="readAction.label"
        :icon="readAction.icon"
        @select="emit('toggleRead')"
      />
      <EmailRowAction
        :label="t('email.thread.actions.archive')"
        icon="hugeicons:archive"
        @select="emit('archive')"
      />
      <EmailRowAction
        v-if="props.isTrashedFolder"
        :label="t('email.thread.actions.restore')"
        icon="hugeicons:delete-put-back"
        @select="emit('trash', false)"
      />
      <EmailRowAction
        v-else
        :label="t('email.thread.actions.trash')"
        icon="hugeicons:delete-02"
        @select="emit('trash', true)"
      />
    </div>
  </li>
</template>
