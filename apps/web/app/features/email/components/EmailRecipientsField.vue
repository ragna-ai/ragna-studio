<script setup lang="ts">
import { XIcon } from '@lucide/vue';
import {
  TagsInput,
  TagsInputInput,
  TagsInputItem,
  TagsInputItemDelete,
  TagsInputItemText,
} from '~/components/ui/tags-input';
import {
  commitRecipientText,
  pastedRecipientList,
} from '~/features/email/lib/recipient-address';

// Props
const props = defineProps<{
  label: string;
  placeholder?: string;
  /** Native `autofocus`, passed through to the underlying input - used by EmailDraftPanel.vue to focus recipients on a fresh forward/new-message draft. */
  autofocus?: boolean;
}>();

// Model: recipient email addresses, one TagsInput tag per address.
const model = defineModel<string[]>({ default: () => [] });

/** What is typed but not a tag yet. */
const text = defineModel<string>('text', { default: '' });

// Refs
const rootEl = useTemplateRef<HTMLDivElement>('rootEl');
const refusedText = ref('');

// Composables
const { t } = useI18n();
const errorId = useId();

// Functions
/** Turns the text into tags. False when part of it is no address and stays in the input. */
function commit(typed: string = text.value): boolean {
  const { recipients, rest } = commitRecipientText(model.value, typed);
  if (recipients !== model.value) model.value = recipients;
  const input = inputElement();
  if (input) input.value = rest;
  text.value = rest;
  refusedText.value = rest;
  return rest === '';
}

function inputElement() {
  return rootEl.value?.querySelector('input');
}

function focus() {
  inputElement()?.focus();
}

function handleInput(event: Event) {
  if (!(event.target instanceof HTMLInputElement)) return;
  // `text` still reads the old value until the parent has rendered.
  const typed = event.target.value;
  text.value = typed;
  refusedText.value = '';
  const isComma = event instanceof InputEvent && event.data === ',';
  // A comma inside an open quote belongs to a name, which the split keeps whole.
  const isInQuote = typed.split('"').length % 2 === 0;
  if (isComma && !event.isComposing && !isInQuote) commit(typed);
}

// Default-preventing Enter also stops TagsInput from adding the raw text as a tag.
function handleEnter(event: KeyboardEvent) {
  if (!(event.target instanceof HTMLInputElement) || event.isComposing) return;
  if (event.target.value.trim() === '') return;
  event.preventDefault();
  commit(event.target.value);
}

function handlePaste(event: ClipboardEvent) {
  const input = event.target;
  if (!(input instanceof HTMLInputElement)) return;
  const list = pastedRecipientList({
    text: input.value,
    selectionStart: input.selectionStart ?? input.value.length,
    selectionEnd: input.selectionEnd ?? input.value.length,
    pasted: event.clipboardData?.getData('text/plain') ?? '',
  });
  if (list === null) return;
  event.preventDefault();
  commit(list);
}

defineExpose({ commit, focus });
</script>

<template>
  <div class="flex items-start gap-2 border-b py-1.5">
    <span class="mt-1.5 w-10 shrink-0 text-sm text-muted-foreground">{{
      props.label
    }}</span>
    <div ref="rootEl" class="flex min-w-0 flex-1 flex-col gap-1">
      <!-- No delimiter: TagsInput would add the typed text without checking it. -->
      <TagsInput
        v-model="model"
        delimiter=""
        class="border-0 px-0 shadow-none focus-within:ring-0"
      >
        <TagsInputItem v-for="address in model" :key="address" :value="address">
          <TagsInputItemText />
          <TagsInputItemDelete>
            <XIcon class="size-3" />
          </TagsInputItemDelete>
        </TagsInputItem>
        <TagsInputInput
          :placeholder="props.placeholder"
          :autofocus="props.autofocus"
          :aria-label="props.label"
          :aria-invalid="refusedText !== ''"
          :aria-describedby="refusedText === '' ? undefined : errorId"
          @input="handleInput"
          @keydown.enter="handleEnter"
          @paste="handlePaste"
          @blur="commit()"
        />
      </TagsInput>
      <p
        v-if="refusedText"
        :id="errorId"
        role="alert"
        class="text-sm text-destructive"
      >
        {{ t('email.compose.invalidRecipient', { address: refusedText }) }}
      </p>
    </div>
  </div>
</template>
