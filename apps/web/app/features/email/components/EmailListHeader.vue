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
import type { EmailIntegrationId } from '~/features/email/types';

// Props
const props = defineProps<{
  integrationId: EmailIntegrationId;
  /** True when the user folded the mail nav and there is room to open it. */
  canExpandNav: boolean;
}>();

// Emits
const emit = defineEmits<{ expandNav: [] }>();

// Refs
const search = defineModel<string>({ required: true });
const expandButton =
  useTemplateRef<InstanceType<typeof Button>>('expandButton');

// Composables
const { t } = useI18n();

// Functions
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
          v-model="search"
          :placeholder="t('email.sidebar.searchPlaceholder')"
          :aria-label="t('email.sidebar.searchPlaceholder')"
        />
        <InputGroupAddon align="inline-end">
          <Tooltip>
            <TooltipTrigger as-child>
              <InputGroupButton
                type="button"
                size="icon-2xs"
                :aria-label="t('email.sidebar.searchHintLabel')"
              >
                <Icon name="hugeicons:help-circle" class="size-3.5" />
              </InputGroupButton>
            </TooltipTrigger>
            <TooltipContent side="bottom">
              {{ t(`email.sidebar.searchHint.${props.integrationId}`) }}
            </TooltipContent>
          </Tooltip>
        </InputGroupAddon>
      </InputGroup>
    </TooltipProvider>
  </header>
</template>
