<script setup lang="ts">
import { Button } from '~/components/ui/button';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from '~/components/ui/input-group';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '~/components/ui/tooltip';
import EmailFilterPopover from '~/features/email/components/EmailFilterPopover.vue';
import type { EmailQuickFilters } from '~/features/email/lib/email-quick-filters';

// Props
const props = defineProps<{
  filters: EmailQuickFilters;
  /** False where the filters don't apply to the list. */
  canFilter: boolean;
  /** True when the user folded the mail nav and there is room to open it. */
  canExpandNav: boolean;
}>();

// Emits
const emit = defineEmits<{
  expandNav: [];
  clearSearch: [];
  changeFilters: [Partial<EmailQuickFilters>];
}>();

// Refs
const search = defineModel<string>({ required: true });
const expandButton =
  useTemplateRef<InstanceType<typeof Button>>('expandButton');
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

defineExpose({
  focusExpandButton: () => expandButton.value?.$el.focus(),
});
</script>

<template>
  <header class="flex h-topbar shrink-0 items-center gap-2 border-b px-4">
    <TooltipProvider :delay-duration="300">
      <Tooltip v-if="props.canExpandNav" ignore-non-keyboard-focus>
        <TooltipTrigger as-child>
          <Button
            ref="expandButton"
            type="button"
            variant="ghost"
            size="icon-sm"
            class="text-icon"
            :aria-label="t('email.nav.expand')"
            @click="emit('expandNav')"
          >
            <Icon name="hugeicons:panel-left-close" class="size-4" />
          </Button>
        </TooltipTrigger>
        <TooltipContent>{{ t('email.nav.expand') }}</TooltipContent>
      </Tooltip>
      <InputGroup size="sm">
        <InputGroupAddon>
          <Icon name="hugeicons:search-01" class="size-4" />
        </InputGroupAddon>
        <InputGroupInput
          ref="searchInput"
          v-model="search"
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
    </TooltipProvider>
    <EmailFilterPopover
      v-if="props.canFilter && !search"
      :filters="props.filters"
      @change="emit('changeFilters', $event)"
    />
  </header>
</template>
