<script setup lang="ts">
import RichTextEditor from '~/components/editor/RichTextEditor.vue';
import { useRichTextEditor } from '~/components/editor/useRichTextEditor';
import { Button } from '~/components/ui/button';
import { Input } from '~/components/ui/input';
import EmailComposerAttachments from '~/features/email/components/EmailComposerAttachments.vue';
import EmailRecipientsField from '~/features/email/components/EmailRecipientsField.vue';
import {
  useAutosaveEmailDraft,
  useSendEmailDraft,
} from '~/features/email/composables/useEmailDraftApi';
import type {
  EmailDraft,
  EmailDraftAttachment,
  EmailDraftEditableFields,
  EmailParticipant,
  MediaListItem,
  SendEmailResponse,
} from '~/features/email/types';
import { useAutosave } from '~/composables/autosave/useAutosave';

// The one form behind every draft (new mail, reply, reply-all, forward, and
// AI-draft review). Every draft is a persisted row by the time this mounts,
// so `draft` seeds the form once.
//
// This component owns both draft mutations (autosave PATCH and send): send
// has to wait for the save, so the save lives where it can be awaited.
// EmailDraftPanel.vue renders `saving`/`saved` off this component's events.
const props = defineProps<{
  draft: EmailDraft;
  /** 'start'/'end' focuses the body; omitted means don't autofocus it (e.g. recipients should get focus instead). */
  autofocus?: 'start' | 'end';
  recipientsAutofocus?: boolean;
  /** True once the panel has started discarding this draft, so nothing is saved back. */
  suppressFlush?: boolean;
}>();

const emit = defineEmits<{
  sent: [SendEmailResponse];
  saving: [boolean];
  saved: [];
}>();

// Composables
const { t } = useI18n();
const { mutateAsync: sendEmailDraft, isPending: isSending } =
  useSendEmailDraft();
const { mutateAsync: saveDraft } = useAutosaveEmailDraft(props.draft.id);

// Refs
const to = ref<string[]>(
  props.draft.to.map((participant) => participant.email),
);
const cc = ref<string[]>(
  props.draft.cc.map((participant) => participant.email),
);
const bcc = ref<string[]>(
  props.draft.bcc.map((participant) => participant.email),
);
const showCcBcc = ref(cc.value.length > 0 || bcc.value.length > 0);
const subject = ref(props.draft.subject ?? '');
const draftAttachments = ref<EmailDraftAttachment[]>(props.draft.attachments);
const files = ref<File[]>([]);
const media = ref<MediaListItem[]>([]);
const controller = useRichTextEditor({
  content: props.draft.content,
  profile: 'email',
  placeholder: t('email.compose.bodyPlaceholder'),
  autofocus: props.autofocus,
  onUpdate: () => markChanged(),
});

// `flush` forces the provider write-back; the queue sets it for saves on leave and before send.
const {
  status: autosaveStatus,
  markChanged,
  saveNow,
  discardAndStop,
} = useAutosave({
  getValue: buildSnapshot,
  save: (snapshot, { trigger }) =>
    saveDraft({
      draftId: props.draft.id,
      threadId: props.draft.threadId,
      ...snapshot,
      flush: trigger === 'now',
    }),
});

watch([to, cc, bcc, subject], markChanged);
watch(autosaveStatus, (status) => {
  emit('saving', status === 'saving');
  if (status === 'saved') emit('saved');
});
watch(
  () => props.suppressFlush,
  (isDiscarding) => {
    if (isDiscarding) discardAndStop();
  },
);

// Computed
const canSend = computed(
  () =>
    to.value.length > 0 && subject.value.trim().length > 0 && !isSending.value,
);

// Functions
function toParticipants(addresses: string[]): EmailParticipant[] {
  return addresses.map((email) => ({ email, name: null }));
}

/** The HTML/text pair every draft-writing payload below sends together, straight off the live editor (see EmailDraftEditableFields's doc comment). */
function buildContentFields(): Pick<
  EmailDraftEditableFields,
  'content' | 'text'
> {
  return {
    content: controller.getContent(),
    text: controller.getText(),
  };
}

function buildSnapshot(): EmailDraftEditableFields {
  const { content, text } = buildContentFields();
  return {
    to: toParticipants(to.value),
    cc: toParticipants(cc.value),
    bcc: toParticipants(bcc.value),
    subject: subject.value,
    content,
    text,
    attachments: draftAttachments.value,
  };
}

function removeDraftAttachment(attachment: EmailDraftAttachment) {
  draftAttachments.value = draftAttachments.value.filter(
    (candidate) =>
      candidate.providerMessageId !== attachment.providerMessageId ||
      candidate.providerAttachmentId !== attachment.providerAttachmentId,
  );
  markChanged();
}

// Both mutations already toast their own errors (useEmailDraftApi.ts's
// onError); the try/catch here only stops that rejection from also
// surfacing as an unhandled promise rejection, and keeps the composer open
// (no 'sent' emit) so the user can retry.
async function handleSend() {
  if (!canSend.value) return;

  // Send acts on the provider-side draft, which only reflects the last flushed PATCH. Flush even
  // with nothing pending: timer saves don't write back to the provider.
  markChanged();
  const isSaved = await saveNow();
  if (!isSaved) return;

  try {
    const { content, text } = buildContentFields();
    const result = await sendEmailDraft({
      draftId: props.draft.id,
      threadId: props.draft.threadId,
      to: to.value,
      cc: cc.value.length > 0 ? cc.value : undefined,
      bcc: bcc.value.length > 0 ? bcc.value : undefined,
      subject: subject.value.trim(),
      html: content,
      text,
      content,
      files: files.value,
      mediaIds: media.value.map((item) => item.id),
    });

    discardAndStop();
    emit('sent', result);
  } catch {
    // Already toasted by the mutation's onError.
  }
}
</script>

<template>
  <form
    class="flex min-h-0 flex-1 flex-col overflow-y-auto"
    @submit.prevent="handleSend"
  >
    <div class="shrink-0 space-y-1 px-4 pt-3">
      <EmailRecipientsField
        v-model="to"
        :label="t('email.compose.to')"
        :autofocus="props.recipientsAutofocus"
      />
      <template v-if="showCcBcc">
        <EmailRecipientsField v-model="cc" :label="t('email.compose.cc')" />
        <EmailRecipientsField v-model="bcc" :label="t('email.compose.bcc')" />
      </template>
      <button
        v-else
        type="button"
        class="pb-1 text-xs text-muted-foreground hover:text-foreground"
        @click="showCcBcc = true"
      >
        {{ t('email.compose.addCcBcc') }}
      </button>
      <div class="flex items-center gap-2 border-b py-1.5">
        <span class="w-10 shrink-0 text-sm text-muted-foreground">{{
          t('email.compose.subject')
        }}</span>
        <Input
          v-model="subject"
          size="sm"
          class="flex-1 border-0 px-0 shadow-none focus-visible:ring-0 focus-visible:ring-offset-0"
          :placeholder="t('email.compose.subjectPlaceholder')"
        />
      </div>
    </div>

    <RichTextEditor :controller="controller" class="min-h-40 px-4 py-3" />

    <div class="shrink-0 space-y-3 border-t px-4 py-3">
      <EmailComposerAttachments
        v-model:files="files"
        v-model:media="media"
        :draft-attachments="draftAttachments"
        @remove-draft-attachment="removeDraftAttachment"
      />
      <div class="flex items-center justify-end gap-2">
        <slot name="extra-actions" />
        <Button :loading="isSending" type="submit" :disabled="!canSend">
          {{ t('email.compose.send') }}
        </Button>
      </div>
    </div>
  </form>
</template>
