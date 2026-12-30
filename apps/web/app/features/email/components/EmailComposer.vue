<script setup lang="ts">
import { EMAIL_SUBJECT_MAX_LENGTH } from '@repo/utils/field-schemas';
import RichTextEditor from '~/components/editor/RichTextEditor.vue';
import { useRichTextEditor } from '~/components/editor/useRichTextEditor';
import { Button } from '~/components/ui/button';
import { Input } from '~/components/ui/input';
import EmailAttachMenu from '~/features/email/components/EmailAttachMenu.vue';
import EmailComposerAttachments from '~/features/email/components/EmailComposerAttachments.vue';
import EmailRecipientsField from '~/features/email/components/EmailRecipientsField.vue';
import {
  useAutosaveEmailDraft,
  useIsEmailDraftDiscarded,
  useRemoveCachedEmailDraft,
  useSendEmailDraft,
} from '~/features/email/composables/useEmailDraftApi';
import {
  EMAIL_MAX_TOTAL_ATTACHMENT_BYTES,
  totalAttachmentBytes,
} from '~/features/email/lib/attachments/email-attachment-limits';
import {
  collectParticipantNames,
  toNamedParticipants,
} from '~/features/email/lib/recipients/participant-names';
import type {
  EmailDraft,
  EmailDraftAttachment,
  EmailDraftEditableFields,
  MediaListItem,
  SendEmailResponse,
} from '~/features/email/types';
import { toast } from '~/lib/toast';
import type { AutosaveStatus } from '~/composables/autosave/autosave-queue';
import { autosaveKeys } from '~/composables/autosave/autosave-keys';
import {
  useAutosave,
  type LeaveQuestion,
} from '~/composables/autosave/useAutosave';

// Send has to wait for the save, so this component owns both mutations.
const props = defineProps<{
  draft: EmailDraft;
  /** Omitted means no autofocus. */
  autofocus?: 'start' | 'end';
  recipientsAutofocus?: boolean;
}>();

const emit = defineEmits<{
  sent: [SendEmailResponse];
  'save-status': [AutosaveStatus];
  /** Uploaded and library files are not saved with the draft. */
  'unsaved-files-change': [];
}>();

// Composables
const { n, t } = useI18n();
const { mutateAsync: sendEmailDraft, isPending: isSending } =
  useSendEmailDraft();
const { mutateAsync: saveDraft } = useAutosaveEmailDraft(props.draft.id);
const isRecordDiscarded = useIsEmailDraftDiscarded(props.draft.id);
const removeCachedDraft = useRemoveCachedEmailDraft();

// Refs
const toText = ref('');
const ccText = ref('');
const bccText = ref('');
const toField = useTemplateRef('toField');
const ccField = useTemplateRef('ccField');
const bccField = useTemplateRef('bccField');
const attachmentsRef = useTemplateRef('attachmentsRef');
const subjectId = useId();
const subjectErrorId = useId();
const files = ref<File[]>([]);
const media = ref<MediaListItem[]>([]);
// The composer can stay mounted after Send until the drafts are read again.
let isSent = false;
// `flush` forces the provider write-back, set for saves on leave and before send.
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
  save: async (snapshot, { trigger }) => {
    const { draft } = await saveDraft({
      draftId: props.draft.id,
      threadId: props.draft.threadId,
      ...snapshot,
      flush: trigger === 'now',
    });
    storedAttachments.value = draft.attachments;
  },
  canSave: () => subject.value.length <= EMAIL_SUBJECT_MAX_LENGTH,
  isRecordDiscarded,
  onLeaveWithoutSaving: () =>
    removeCachedDraft(props.draft.id, props.draft.threadId),
  getLeaveQuestion: getLostFilesQuestion,
});

// Unsaved text left behind wins over the stored draft.
const initial: EmailDraftEditableFields | EmailDraft =
  restoredValue ?? props.draft;
const participantNames = collectParticipantNames([
  ...initial.to,
  ...initial.cc,
  ...initial.bcc,
]);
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
const storedAttachments: Ref<EmailDraftAttachment[]> = ref(
  props.draft.attachments,
);
// Text left unsaved by an older version has no removed ids.
const removedAttachmentIds: Ref<string[]> = ref(
  restoredValue?.removedAttachmentIds ?? [],
);
const controller = useRichTextEditor({
  content: initial.content,
  profile: 'email',
  placeholder: t('email.compose.bodyPlaceholder'),
  autofocus: props.autofocus,
  onUpdate: () => markChanged(),
});

watch([to, cc, bcc, subject], markChanged);
watch([files, media], () => emit('unsaved-files-change'));
watch(autosaveStatus, (status) => emit('save-status', status));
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
const draftAttachments = computed(() =>
  storedAttachments.value.filter(
    ({ id }) => !removedAttachmentIds.value.includes(id),
  ),
);
const attachmentBytes = computed(() =>
  totalAttachmentBytes([
    ...draftAttachments.value,
    ...files.value,
    ...media.value,
  ]),
);
// Typed recipient text counts: Send turns it into a tag or explains why not.
const canSend = computed(
  () =>
    (to.value.length > 0 || toText.value.trim() !== '') &&
    subject.value.trim().length > 0 &&
    !isSubjectTooLong.value &&
    attachmentBytes.value <= EMAIL_MAX_TOTAL_ATTACHMENT_BYTES &&
    !isSending.value,
);
const hasAttachments = computed(
  () =>
    files.value.length > 0 ||
    media.value.length > 0 ||
    draftAttachments.value.length > 0,
);

// Functions
async function openCcBcc() {
  showCcBcc.value = true;
  await nextTick();
  ccField.value?.focus();
}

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
    to: toNamedParticipants(to.value, participantNames),
    cc: toNamedParticipants(cc.value, participantNames),
    bcc: toNamedParticipants(bcc.value, participantNames),
    subject: subject.value,
    content,
    text,
    removedAttachmentIds: removedAttachmentIds.value,
  };
}

function getLostFilesQuestion(): LeaveQuestion | undefined {
  const count = files.value.length + media.value.length;
  if (count === 0 || isSent || isRecordDiscarded()) return undefined;
  return {
    title: t('email.compose.leaveFiles.title'),
    message: t('email.compose.leaveFiles.message', count),
  };
}

function removeDraftAttachment(attachment: EmailDraftAttachment) {
  removedAttachmentIds.value = [...removedAttachmentIds.value, attachment.id];
  markChanged();
}

function isShowingAttachments(ids: string[]): boolean {
  return (
    draftAttachments.value.length === ids.length &&
    draftAttachments.value.every(({ id }) => ids.includes(id))
  );
}

/** False when a field holds a non-address. The first such field gets focus. */
function commitTypedRecipients(): boolean {
  const fields = [toField.value, ccField.value, bccField.value];
  const refusing = fields.filter((field) => field && !field.commit());
  refusing[0]?.focus();
  return refusing.length === 0;
}

// The mutations toast their own errors. The composer stays open for a retry.
async function handleSend() {
  if (!canSend.value || !commitTypedRecipients()) return;
  const shownAttachmentIds = draftAttachments.value.map(({ id }) => id);
  // Lets the recipient watcher run, so the save below covers the new tags.
  await nextTick();
  if (to.value.length === 0) return;

  // Flush even with nothing pending: timer saves don't write back to the provider.
  markChanged();
  const isSaved = await saveNow();
  if (!isSaved) return;
  // The mailbox draft changed: the user checks the new list before it goes out.
  if (!isShowingAttachments(shownAttachmentIds)) {
    toast.error(t('email.toast.attachmentsChanged'));
    return;
  }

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

    isSent = true;
    discardAndStop();
    emit('sent', result);
  } catch {
    // Already toasted by the mutation's onError.
  }
}
</script>

<template>
  <form class="flex min-h-0 flex-auto flex-col" @submit.prevent="handleSend">
    <div class="flex min-h-0 flex-auto flex-col overflow-y-auto">
      <div class="shrink-0">
        <EmailRecipientsField
          ref="toField"
          v-model="to"
          v-model:text="toText"
          :label="t('email.compose.to')"
          :names="participantNames"
          :autofocus="props.recipientsAutofocus"
        >
          <template v-if="!showCcBcc" #trailing>
            <Button
              type="button"
              variant="link"
              class="h-5 px-0 text-small font-normal text-muted-foreground"
              :aria-label="t('email.compose.addCcBccLabel')"
              @click="openCcBcc"
            >
              {{ t('email.compose.addCcBcc') }}
            </Button>
          </template>
        </EmailRecipientsField>
        <template v-if="showCcBcc">
          <EmailRecipientsField
            ref="ccField"
            v-model="cc"
            v-model:text="ccText"
            :label="t('email.compose.cc')"
            :names="participantNames"
          />
          <EmailRecipientsField
            ref="bccField"
            v-model="bcc"
            v-model:text="bccText"
            :label="t('email.compose.bcc')"
            :names="participantNames"
          />
        </template>
        <div class="mx-4 flex h-10 items-center border-b">
          <label
            :for="subjectId"
            class="w-14 shrink-0 text-small text-muted-foreground"
          >
            {{ t('email.compose.subject') }}
          </label>
          <Input
            :id="subjectId"
            v-model="subject"
            class="h-9 border-0 px-0 text-body shadow-none focus-visible:ring-0 focus-visible:ring-offset-0"
            :placeholder="t('email.compose.subjectPlaceholder')"
            :aria-invalid="isSubjectTooLong"
            :aria-describedby="isSubjectTooLong ? subjectErrorId : undefined"
          />
        </div>
        <p
          v-if="isSubjectTooLong"
          :id="subjectErrorId"
          role="alert"
          class="pt-1 pr-4 pl-18 text-small text-destructive"
        >
          {{ t('common.maxLength', { max: n(EMAIL_SUBJECT_MAX_LENGTH) }) }}
        </p>
      </div>

      <div
        class="flex min-h-40 flex-auto cursor-text flex-col overflow-y-auto p-4"
        @mousedown.self.prevent="controller.focusEnd()"
      >
        <RichTextEditor
          :controller="controller"
          class="min-h-6 shrink-0 text-chat"
        />
        <p
          v-if="props.draft.quotedHtml"
          class="mt-4 shrink-0 text-caption text-muted-foreground"
        >
          {{ t('email.compose.quoteNote') }}
        </p>
      </div>

      <div class="shrink-0" :class="{ 'px-4 pb-4': hasAttachments }">
        <EmailComposerAttachments
          ref="attachmentsRef"
          v-model:files="files"
          v-model:media="media"
          :draft-attachments="draftAttachments"
          :total-bytes="attachmentBytes"
          @remove-draft-attachment="removeDraftAttachment"
        />
      </div>
    </div>

    <div class="flex h-12 shrink-0 items-center gap-2 border-t px-4">
      <EmailAttachMenu
        @upload="attachmentsRef?.openFilePicker()"
        @pick-media="attachmentsRef?.openMediaPicker()"
      />
      <div class="ml-auto flex items-center gap-2">
        <slot name="extra-actions" />
        <!-- mousedown.prevent: a blur would add tags and could move the button before the click lands. -->
        <Button
          :loading="isSending"
          type="submit"
          size="sm"
          leading-icon="hugeicons:sent"
          :disabled="!canSend"
          @mousedown.prevent
        >
          {{ t('email.compose.send') }}
        </Button>
      </div>
    </div>
  </form>
</template>
