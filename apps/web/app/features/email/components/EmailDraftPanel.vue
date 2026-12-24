<script setup lang="ts">
import { Button } from '~/components/ui/button';
import { Spinner } from '~/components/ui/spinner';
import type { AutosaveStatus } from '~/composables/autosave/autosave-queue';
import { useAutosaveSettled } from '~/composables/autosave/useAutosaveSettled';
import EmailComposer from '~/features/email/components/EmailComposer.vue';
import EmailDraftAgent from '~/features/email/components/EmailDraftAgent.vue';
import EmailDraftPanelHeader from '~/features/email/components/EmailDraftPanelHeader.vue';
import EmailDraftWriting from '~/features/email/components/EmailDraftWriting.vue';
import { useDiscardEmailDraft } from '~/features/email/composables/useEmailDraftApi';
import { MAIL_DRAFT_PANEL_CLASS } from '~/features/email/lib/threads/email-display';
import type {
  EmailDraft,
  EmailDraftKind,
  SendEmailResponse,
} from '~/features/email/types';

interface DraftTitle {
  icon: `hugeicons:${string}`;
  label: string;
}

// The one draft surface, used by all five entry points (new, reply,
// reply-all, forward, AI) and rendered inline wherever a thread's active
// draft appears. Recipients,
// subject and body come straight off `draft` - seeding happens server-side
// at creation, this panel only renders what it's given and hosts the
// discard action; EmailComposer.vue owns the autosave/send mutations
// themselves (see its header comment) and reports the save state up.
const props = defineProps<{
  draft: EmailDraft;
  /** Reads the query `draft` comes from again. */
  refetchDraft: () => Promise<unknown>;
}>();

const emit = defineEmits<{
  sent: [SendEmailResponse];
}>();

// Composables
const { t } = useI18n();
const { formatRelative } = useDateTimeFormat();
const { mutate: discardDraft, isPending: isDiscarding } =
  useDiscardEmailDraft();
// The composer seeds once, so it waits for saves still running from an earlier visit.
const isSettled = useAutosaveSettled(
  'email-draft',
  () => props.draft.id,
  props.refetchDraft,
);

// Refs
const rootEl = useTemplateRef<HTMLDivElement>('rootEl');
/** Undefined until something was saved or is about to be. */
const saveStatus = ref<AutosaveStatus>();
const composerRef = useTemplateRef('composerRef');

// Computed
const title = computed<DraftTitle>(() => {
  const titles: Record<EmailDraftKind, DraftTitle> = {
    reply: {
      icon: 'hugeicons:mail-reply-01',
      label: t('email.draft.panel.yourReply'),
    },
    forward: {
      icon: 'hugeicons:mail-send-01',
      label: t('email.message.forward'),
    },
    new: {
      icon: 'hugeicons:pencil-edit-02',
      label: t('email.compose.newTitle'),
    },
  };
  return titles[props.draft.kind];
});
// Forward and new mail start with empty recipients, so focus goes there;
// reply already has a recipient and starts the cursor in the body instead
// (the spec covers forward/reply; `new` follows the same rule by choice).
const bodyAutofocus = computed<'start' | 'end' | undefined>(() =>
  props.draft.kind === 'reply' ? 'start' : undefined,
);
const recipientsAutofocus = computed(() => props.draft.kind !== 'reply');

// Functions
function showSaveStatus(status: AutosaveStatus) {
  saveStatus.value = status;
}

/** "Saved" would suggest that a changed file was saved too. */
function withdrawSaved() {
  if (saveStatus.value === 'saved') saveStatus.value = undefined;
}

function handleDiscard() {
  discardDraft({ draftId: props.draft.id, threadId: props.draft.threadId });
}

defineExpose({
  scrollIntoView: () =>
    rootEl.value?.scrollIntoView({ behavior: 'smooth', block: 'center' }),
});
</script>

<template>
  <div
    v-if="props.draft.status === 'generating' || props.draft.status === 'ready'"
    ref="rootEl"
    :class="MAIL_DRAFT_PANEL_CLASS"
  >
    <EmailDraftWriting
      v-if="props.draft.status === 'generating'"
      :agent-id="props.draft.agentId"
    />
    <template v-else>
      <EmailDraftPanelHeader>
        <template v-if="props.draft.origin === 'ai'">
          <EmailDraftAgent :agent-id="props.draft.agentId">
            <span class="min-w-0 truncate text-muted-foreground">
              {{ t('email.draft.panel.agentDrafted') }}
            </span>
          </EmailDraftAgent>
          <span class="shrink-0 text-caption text-muted-foreground">
            {{ formatRelative(props.draft.createdAt) }}
          </span>
        </template>
        <template v-else>
          <Icon :name="title.icon" class="size-3.5 shrink-0 text-icon" />
          <span class="min-w-0 truncate font-medium">{{ title.label }}</span>
        </template>
        <template #status>
          <div role="status">
            <Button
              v-if="saveStatus === 'failed'"
              type="button"
              variant="link"
              size="sm"
              class="h-auto gap-1 px-0 text-caption text-destructive"
              @click="composerRef?.saveNow()"
            >
              <Icon name="hugeicons:alert-circle" class="size-3.5" />
              {{ t('common.saveStatus.failed') }}
            </Button>
            <span
              v-else-if="saveStatus === 'saving'"
              class="text-muted-foreground"
            >
              {{ t('email.draft.panel.saving') }}
            </span>
            <span
              v-else-if="saveStatus === 'saved'"
              class="flex items-center gap-1 text-muted-foreground"
            >
              <Icon
                name="hugeicons:checkmark-circle-02"
                class="size-3.5 shrink-0"
              />
              {{ t('email.draft.panel.saved') }}
            </span>
          </div>
        </template>
      </EmailDraftPanelHeader>
      <div v-if="!isSettled" class="flex justify-center py-4">
        <Spinner />
      </div>
      <EmailComposer
        v-else
        ref="composerRef"
        :draft="props.draft"
        :autofocus="bodyAutofocus"
        :recipients-autofocus="recipientsAutofocus"
        @save-status="showSaveStatus"
        @unsaved-files-change="withdrawSaved"
        @sent="emit('sent', $event)"
      >
        <template #extra-actions>
          <Button
            leading-icon="hugeicons:delete-02"
            type="button"
            variant="ghost"
            size="sm"
            :disabled="isDiscarding"
            @click="handleDiscard"
          >
            {{ t('email.draft.discard') }}
          </Button>
        </template>
      </EmailComposer>
    </template>
  </div>
</template>
