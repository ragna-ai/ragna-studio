<script setup lang="ts">
import { EMAIL_SUBJECT_MAX_LENGTH } from '@repo/utils/field-schemas';
import RichTextEditor from '~/components/editor/RichTextEditor.vue';
import { useRichTextEditor } from '~/components/editor/useRichTextEditor';
import { Button } from '~/components/ui/button';
import { Input } from '~/components/ui/input';
import EmailComposerAttachments from '~/features/email/components/EmailComposerAttachments.vue';
import EmailRecipientsField from '~/features/email/components/EmailRecipientsField.vue';
import {
  useAutosaveEmailDraft,
  useIsEmailDraftDiscarded,
  useRemoveCachedEmailDraft,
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
import type { AutosaveStatus } from '~/composables/autosave/autosave-queue';
import { autosaveKeys } from '~/composables/autosave/autosave-keys';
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
}>();

const emit = defineEmits<{
  sent: [SendEmailResponse];
  'save-status': [AutosaveStatus];
}>();

// Composables
const { n, t } = useI18n();
const { mutateAsync: sendEmailDraft, isPending: isSending } =
  useSendEmailDraft();
const { mutateAsync: saveDraft } = useAutosaveEmailDraft(props.draft.id);
const isRecordDiscarded = useIsEmailDraftDiscarded(props.draft.id);
const removeCachedDraft = useRemoveCachedEmailDraft();

// Refs
// Recipient text that isn't a tag yet.
const toText = ref('');
const ccText = ref('');
const bccText = ref('');
const toField = useTemplateRef('toField');
const ccField = useTemplateRef('ccField');
const bccField = useTemplateRef('bccField');
const subjectErrorId = useId();
const files = ref<File[]>([]);
const media = ref<MediaListItem[]>([]);
// `flush` forces the provider write-back; the queue sets it for saves on leave and before send.
const {
  restoredValue,
  status: autosaveStatus,
  markChanged,
  saveNow,
  discardAndStop,
} = useAutosave<EmailDraftEditableFields>({
  autosaveKey: autosaveKeys.emailDraft(props.draft.id),
  getItemName: () => subject.value.trim() || undefined,
  getValue: buildSnapshot,
  save: (snapshot, { trigger }) =>
    saveDraft({
      draftId: props.draft.id,
      threadId: props.draft.threadId,
      ...snapshot,
      flush: trigger === 'now',
    }),
  canSave: () => subject.value.length <= EMAIL_SUBJECT_MAX_LENGTH,
  isRecordDiscarded,
  onLeaveWithoutSaving: () =>
    removeCachedDraft(props.draft.id, props.draft.threadId),
});

// A reopened draft starts with text that was left unsaved, else with the stored draft.
const initial: EmailDraftEditableFields | EmailDraft =
  restoredValue ?? props.draft;
const to: Ref<string[]> = ref(
  initial.to.map((participant) => participant.email),
);
const cc: Ref<string[]> = ref(
  initial.cc.map((participant) => participant.email),
);
const bcc: Ref<string[]> = ref(
  initial.bcc.map((participant) => participant.email),
);
const showCcBcc = ref(cc.value.length > 0 || bcc.value.length > 0);
const subject: Ref<string> = ref(initial.subject ?? '');
const draftAttachments: Ref<EmailDraftAttachment[]> = ref(initial.attachments);
const controller = useRichTextEditor({
  content: initial.content,
  profile: 'email',
  placeholder: t('email.compose.bodyPlaceholder'),
  autofocus: props.autofocus,
  onUpdate: () => markChanged(),
});

watch([to, cc, bcc, subject], markChanged);
watch(autosaveStatus, (status) => emit('save-status', status));
// A draft that opens on unsaved text reports it too.
onMounted(() => {
  if (restoredValue) {
    emit('save-status', autosaveStatus.value);
  }
});
defineExpose({ saveNow });

// Computed
const isSubjectTooLong = computed(
  () => subject.value.length > EMAIL_SUBJECT_MAX_LENGTH,
);
// Typed recipient text counts: Send turns it into a tag or explains why not.
const canSend = computed(
  () =>
    (to.value.length > 0 || toText.value.trim() !== '') &&
    subject.value.trim().length > 0 &&
    !isSubjectTooLong.value &&
    !isSending.value,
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

/** False when a field holds text that is no address; the first such field gets focus. */
function commitTypedRecipients(): boolean {
  const fields = [toField.value, ccField.value, bccField.value];
  const refusing = fields.filter((field) => field && !field.commit());
  refusing[0]?.focus();
  return refusing.length === 0;
}

// Both mutations already toast their own errors (useEmailDraftApi.ts's
// onError); the try/catch here only stops that rejection from also
// surfacing as an unhandled promise rejection, and keeps the composer open
// (no 'sent' emit) so the user can retry.
async function handleSend() {
  if (!canSend.value || !commitTypedRecipients()) return;
  // Lets the recipient watcher run, so the save below covers the new tags.
  await nextTick();
  if (to.value.length === 0) return;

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
        ref="toField"
        v-model="to"
        v-model:text="toText"
        :label="t('email.compose.to')"
        :autofocus="props.recipientsAutofocus"
      />
      <template v-if="showCcBcc">
        <EmailRecipientsField
          ref="ccField"
          v-model="cc"
          v-model:text="ccText"
          :label="t('email.compose.cc')"
        />
        <EmailRecipientsField
          ref="bccField"
          v-model="bcc"
          v-model:text="bccText"
          :label="t('email.compose.bcc')"
        />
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
          :aria-invalid="isSubjectTooLong"
          :aria-describedby="isSubjectTooLong ? subjectErrorId : undefined"
        />
      </div>
      <p
        v-if="isSubjectTooLong"
        :id="subjectErrorId"
        role="alert"
        class="text-sm text-destructive"
      >
        {{ t('common.maxLength', { max: n(EMAIL_SUBJECT_MAX_LENGTH) }) }}
      </p>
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
        <!-- mousedown.prevent: a blur would add tags and could move the button before the click lands. -->
        <Button
          :loading="isSending"
          type="submit"
          :disabled="!canSend"
          @mousedown.prevent
        >
          {{ t('email.compose.send') }}
        </Button>
      </div>
    </div>
  </form>
</template>
