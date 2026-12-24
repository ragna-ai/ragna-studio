<script setup lang="ts">
import EmailRowAction from '~/features/email/components/EmailRowAction.vue';
import {
  readToggleAction,
  starToggleAction,
} from '~/features/email/lib/threads/email-display';
import type { EmailThreadSummary } from '~/features/email/types';

// Props
const props = defineProps<{
  thread: EmailThreadSummary;
  isTrashedFolder: boolean;
}>();

// Emits
const emit = defineEmits<{
  star: [boolean];
  toggleRead: [];
  archive: [];
  trash: [];
}>();

// Composables
const { t } = useI18n();

// Computed
const readAction = computed(() => readToggleAction(props.thread.isUnread));
const starAction = computed(() => starToggleAction(props.thread.isStarred));
</script>

<template>
  <div class="flex shrink-0 gap-1">
    <EmailRowAction
      size="icon-sm"
      :label="t(starAction.labelKey)"
      :icon="starAction.icon"
      :icon-class="props.thread.isStarred ? 'text-status-warn' : undefined"
      @select="emit('star', !props.thread.isStarred)"
    />
    <EmailRowAction
      size="icon-sm"
      :label="t(readAction.labelKey)"
      :icon="readAction.icon"
      @select="emit('toggleRead')"
    />
    <EmailRowAction
      size="icon-sm"
      :label="t('email.thread.actions.archive')"
      icon="hugeicons:archive"
      @select="emit('archive')"
    />
    <EmailRowAction
      size="icon-sm"
      :label="
        props.isTrashedFolder
          ? t('email.thread.actions.restore')
          : t('email.thread.actions.trash')
      "
      :icon="
        props.isTrashedFolder
          ? 'hugeicons:delete-put-back'
          : 'hugeicons:delete-02'
      "
      @select="emit('trash')"
    />
  </div>
</template>
