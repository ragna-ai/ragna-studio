<script setup lang="ts">
import { Avatar, AvatarFallback } from '~/components/ui/avatar';
import { useDateTimeFormat } from '~/composables/useDateTimeFormat';
import EmailBlockedImagesNotice from '~/features/email/components/EmailBlockedImagesNotice.vue';
import EmailContentIframe from '~/features/email/components/EmailContentIframe.vue';
import EmailMessageAttachments from '~/features/email/components/EmailMessageAttachments.vue';
import {
  formatAllParticipants,
  formatParticipant,
  participantInitials,
} from '~/features/email/lib/threads/email-display';
import type { EmailMessageDetail } from '~/features/email/types';

// Props
const props = defineProps<{
  message: EmailMessageDetail;
  expanded: boolean;
}>();

// Emits
const emit = defineEmits<{
  toggleExpand: [];
}>();

// Refs
// Kept here, not in the frame, so that collapsing the message doesn't reset them.
const hasBlockedImages = ref(false);
const areImagesAllowed = ref(false);

// Composables
const { t } = useI18n();
const { formatDayTime, formatListTime } = useDateTimeFormat();

// Computed
const senderName = computed(() => formatParticipant(props.message.from));
// Without a name the sender label already is the address.
const senderAddress = computed(() =>
  props.message.from.name?.trim() ? props.message.from.email : null,
);
const recipientsLine = computed(() => {
  const to = formatAllParticipants(props.message.to);
  const cc = formatAllParticipants(props.message.cc);
  return [
    to && t('email.message.to', { recipients: to }),
    cc && t('email.message.cc', { recipients: cc }),
  ]
    .filter(Boolean)
    .join(' · ');
});
</script>

<template>
  <article
    :class="
      props.expanded
        ? 'border-t py-6 first:border-t-0 first:pt-0 first:last:pb-0'
        : 'h-11 border-t'
    "
  >
    <button
      type="button"
      class="flex w-full min-w-0 gap-3 text-left outline-none focus-visible:inset-ring-2 focus-visible:inset-ring-ring"
      :class="props.expanded ? 'items-start' : 'h-full items-center'"
      :aria-expanded="props.expanded"
      @click="emit('toggleExpand')"
    >
      <span v-if="props.message.isUnread" class="sr-only">
        {{ t('email.thread.filters.unread') }}
      </span>
      <Avatar :size="props.expanded ? 'default' : 'sm'">
        <AvatarFallback>{{
          participantInitials(props.message.from)
        }}</AvatarFallback>
      </Avatar>
      <span v-if="props.expanded" class="min-w-0 flex-1">
        <span class="flex h-5 items-center gap-3">
          <span class="flex min-w-0 flex-1 items-center gap-1.5">
            <span
              class="truncate text-body font-medium"
              :class="{ 'font-semibold': props.message.isUnread }"
            >
              {{ senderName }}
            </span>
            <span
              v-if="senderAddress"
              class="truncate text-small text-muted-foreground"
            >
              {{ senderAddress }}
            </span>
          </span>
          <span class="shrink-0 text-caption text-muted-foreground">
            {{ formatDayTime(props.message.sentAt) }}
          </span>
        </span>
        <span class="block h-5 truncate text-small text-muted-foreground">
          {{ recipientsLine }}
        </span>
      </span>
      <template v-else>
        <span class="flex min-w-0 flex-1 items-center gap-2">
          <span
            class="max-w-1/2 shrink-0 truncate text-body font-medium"
            :class="{ 'font-semibold': props.message.isUnread }"
          >
            {{ senderName }}
          </span>
          <span class="truncate text-small text-muted-foreground">
            {{ props.message.snippet }}
          </span>
        </span>
        <span class="shrink-0 text-caption text-muted-foreground">
          {{ formatListTime(props.message.sentAt) }}
        </span>
      </template>
    </button>

    <div v-if="props.expanded" class="mt-4 pl-11">
      <EmailBlockedImagesNotice
        v-if="hasBlockedImages && !areImagesAllowed"
        class="mb-4"
        @load="areImagesAllowed = true"
      />
      <div class="bg-white">
        <EmailContentIframe
          :html="props.message.body?.html ?? ''"
          :are-images-allowed="areImagesAllowed"
          @images-blocked="hasBlockedImages = true"
        />
      </div>

      <EmailMessageAttachments
        :message-id="props.message.id"
        :expanded="props.expanded"
      />
    </div>
  </article>
</template>
