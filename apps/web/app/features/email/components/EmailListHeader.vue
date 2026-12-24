<script setup lang="ts">
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from '~/components/ui/input-group';
import EmailFilterPopover from '~/features/email/components/EmailFilterPopover.vue';
import type { EmailQuickFilters } from '~/features/email/lib/threads/email-quick-filters';

// Props
const props = defineProps<{
  filters: EmailQuickFilters;
  /** False where the filters don't apply to the list. */
  canFilter: boolean;
  /** True while there is no mail to search or filter yet. */
  disabled: boolean;
}>();

// Emits
const emit = defineEmits<{
  clearSearch: [];
  changeFilters: [Partial<EmailQuickFilters>];
}>();

// Refs
const search = defineModel<string>({ required: true });
const searchInput =
  useTemplateRef<InstanceType<typeof InputGroupInput>>('searchInput');

// Composables
const { t } = useI18n();

// Functions
function handleClearSearch() {
  emit('clearSearch');
  // The clear button goes away with the text.
  searchInput.value?.$el.focus();
}
</script>

<template>
  <header class="flex h-topbar shrink-0 items-center gap-2 border-b px-4">
    <InputGroup size="sm">
      <InputGroupAddon>
        <Icon name="hugeicons:search-01" class="size-4" />
      </InputGroupAddon>
      <InputGroupInput
        ref="searchInput"
        v-model="search"
        :disabled="props.disabled"
        :placeholder="t('email.sidebar.searchPlaceholder')"
        :aria-label="t('email.sidebar.searchPlaceholder')"
      />
      <InputGroupAddon
        v-if="search"
        align="inline-end"
        class="has-[>button]:pr-1.25"
      >
        <InputGroupButton
          type="button"
          size="icon-2xs"
          class="text-icon"
          :aria-label="t('email.search.clear')"
          @click="handleClearSearch"
        >
          <Icon name="hugeicons:cancel-01" class="size-3" />
        </InputGroupButton>
      </InputGroupAddon>
    </InputGroup>
    <EmailFilterPopover
      v-if="props.canFilter && !search"
      :filters="props.filters"
      :disabled="props.disabled"
      @change="emit('changeFilters', $event)"
    />
  </header>
</template>
