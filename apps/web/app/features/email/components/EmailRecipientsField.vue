<script setup lang="ts">
import { Button } from '~/components/ui/button';
import {
  TagsInput,
  TagsInputInput,
  TagsInputItem,
  TagsInputItemDelete,
  TagsInputItemText,
} from '~/components/ui/tags-input';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '~/components/ui/tooltip';
import {
  commitRecipientText,
  pastedRecipientList,
} from '~/features/email/lib/recipients/recipient-address';
import { participantNameOf } from '~/features/email/lib/recipients/participant-names';
import type { ParticipantNames } from '~/features/email/lib/recipients/participant-names';

// Props
const props = defineProps<{
  label: string;
  /** Shown on a chip instead of its address. */
  names: ParticipantNames;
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
const inputId = useId();

// Functions
function chipLabel(address: string): string {
  return participantNameOf(props.names, address) ?? address;
}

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
  <div>
    <div class="mx-4 flex min-h-10 items-start border-b">
      <label
        :for="inputId"
        class="flex h-9.75 w-14 shrink-0 items-center text-small text-muted-foreground"
      >
        {{ props.label }}
      </label>
      <div ref="rootEl" class="min-w-0 flex-1">
        <!-- No delimiter: TagsInput would add the typed text without checking it. -->
        <TagsInput
          :id="inputId"
          v-model="model"
          delimiter=""
          class="gap-1 rounded-none border-0 bg-transparent px-0 py-[calc(--spacing(2)-0.5px)] shadow-none focus-within:ring-0"
        >
          <TooltipProvider :delay-duration="300">
            <TagsInputItem
              v-for="address in model"
              :key="address"
              :value="address"
              class="h-6 max-w-60 min-w-0 gap-0.5 rounded-sm bg-chip py-0.5 pr-0.5 pl-2"
            >
              <Tooltip>
                <TooltipTrigger as-child>
                  <TagsInputItemText
                    class="min-w-0 truncate rounded-none p-0 text-small"
                  >
                    {{ chipLabel(address) }}
                  </TagsInputItemText>
                </TooltipTrigger>
                <TooltipContent>{{ address }}</TooltipContent>
              </Tooltip>
              <TagsInputItemDelete
                as-child
                class="mr-0 rounded-sm"
                :aria-label="
                  t('email.compose.removeRecipient', {
                    name: chipLabel(address),
                  })
                "
              >
                <Button variant="ghost" size="icon-2xs">
                  <Icon name="hugeicons:cancel-01" class="size-3" />
                </Button>
              </TagsInputItemDelete>
            </TagsInputItem>
          </TooltipProvider>
          <TagsInputInput
            :placeholder="props.placeholder"
            :autofocus="props.autofocus"
            :aria-invalid="refusedText !== ''"
            :aria-describedby="refusedText === '' ? undefined : errorId"
            class="h-6 min-w-12 px-0 text-small"
            @input="handleInput"
            @keydown.enter="handleEnter"
            @paste="handlePaste"
            @blur="commit()"
          />
        </TagsInput>
      </div>
      <div
        v-if="$slots.trailing"
        class="flex h-9.75 shrink-0 items-center pl-2"
      >
        <slot name="trailing" />
      </div>
    </div>
    <p
      v-if="refusedText"
      :id="errorId"
      role="alert"
      class="pt-1 pr-4 pl-18 text-small text-destructive"
    >
      {{ t('email.compose.invalidRecipient', { address: refusedText }) }}
    </p>
  </div>
</template>
