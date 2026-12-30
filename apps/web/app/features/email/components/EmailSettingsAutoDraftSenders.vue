<script setup lang="ts">
import { Button } from '~/components/ui/button';
import { Input } from '~/components/ui/input';
import { Label } from '~/components/ui/label';
import {
  useAddAutoDraftSender,
  useGetAutoDraftSenders,
  useRemoveAutoDraftSender,
} from '~/features/email/composables/useEmailAutoDraftSenderApi';
import { findAutoDraftSenderProblem } from '~/features/email/lib/recipients/auto-draft-sender-address';
import type { AutoDraftSenderProblem } from '~/features/email/lib/recipients/auto-draft-sender-address';

// Refs
const newSenderEmail = ref('');
const problem = ref<AutoDraftSenderProblem | null>(null);
const listEl = useTemplateRef<HTMLUListElement>('listEl');

// Composables
const { t } = useI18n();
const inputId = useId();
const hintId = useId();
const errorId = useId();
const { data } = useGetAutoDraftSenders();
const { mutate: addSender, isPending: isAdding } = useAddAutoDraftSender();
const { mutate: removeSender } = useRemoveAutoDraftSender();

// Computed
const senders = computed(() => data.value?.senders ?? []);
const describedBy = computed(() =>
  problem.value ? `${hintId} ${errorId}` : hintId,
);

// Functions
function focusInput() {
  document.getElementById(inputId)?.focus();
}

function handleAdd() {
  if (isAdding.value) return;
  const email = newSenderEmail.value.trim();
  problem.value = findAutoDraftSenderProblem(
    email,
    senders.value.map((sender) => sender.senderEmail),
  );
  if (problem.value) {
    focusInput();
    return;
  }
  addSender(email, {
    onSuccess: () => {
      newSenderEmail.value = '';
      focusInput();
    },
  });
}

/** The row now at this place, else the one before it, else the input. */
function focusAfterRemoval(index: number) {
  const buttons = listEl.value?.querySelectorAll('button');
  const next = buttons?.[index] ?? buttons?.[index - 1];
  if (next) next.focus();
  else focusInput();
}

function handleRemove(senderId: string, index: number) {
  removeSender(senderId, {
    onSuccess: async () => {
      await nextTick();
      focusAfterRemoval(index);
    },
  });
}
</script>

<template>
  <div>
    <Label :for="inputId" class="text-small font-medium">
      {{ t('email.settings.drafts.senders.label') }}
    </Label>
    <p :id="hintId" class="mt-1.5 text-caption text-muted-foreground">
      {{ t('email.settings.drafts.senders.hint') }}
    </p>
    <form class="mt-2 flex gap-2" novalidate @submit.prevent="handleAdd">
      <Input
        :id="inputId"
        v-model="newSenderEmail"
        type="email"
        class="flex-1"
        autocomplete="off"
        :placeholder="t('email.settings.drafts.senders.placeholder')"
        :aria-invalid="problem ? true : undefined"
        :aria-describedby="describedBy"
        @input="problem = null"
      />
      <Button type="submit" variant="outline" :loading="isAdding">
        {{ t('email.settings.drafts.senders.add') }}
      </Button>
    </form>
    <p
      v-if="problem"
      :id="errorId"
      role="alert"
      class="mt-1.5 flex gap-1.5 text-small text-destructive"
    >
      <Icon name="hugeicons:alert-02" class="mt-0.5 size-4 shrink-0" />
      {{ t(`email.settings.drafts.senders.${problem}`) }}
    </p>

    <ul v-if="senders.length > 0" ref="listEl" class="mt-2 divide-y">
      <li
        v-for="(sender, index) in senders"
        :key="sender.id"
        class="flex h-10 items-center gap-2"
      >
        <span class="min-w-0 flex-1 truncate text-body">
          {{ sender.senderEmail }}
        </span>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          class="text-icon"
          :aria-label="
            t('email.settings.drafts.senders.remove', {
              email: sender.senderEmail,
            })
          "
          @click="handleRemove(sender.id, index)"
        >
          <Icon name="hugeicons:cancel-01" />
        </Button>
      </li>
    </ul>
  </div>
</template>
