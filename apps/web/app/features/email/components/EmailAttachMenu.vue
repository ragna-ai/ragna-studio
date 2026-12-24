<script setup lang="ts">
import { Button } from '~/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '~/components/ui/dropdown-menu';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '~/components/ui/tooltip';

// Emits
const emit = defineEmits<{
  upload: [];
  pickMedia: [];
}>();

// Composables
const { t } = useI18n();
</script>

<template>
  <TooltipProvider :delay-duration="300">
    <Tooltip>
      <TooltipTrigger as-child>
        <span class="flex">
          <DropdownMenu>
            <DropdownMenuTrigger as-child>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                class="text-icon"
                :aria-label="t('email.compose.attachments.add')"
              >
                <Icon name="hugeicons:attachment-01" class="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent side="top" align="start">
              <DropdownMenuItem @select="emit('upload')">
                <Icon name="hugeicons:attachment-01" class="shrink-0" />
                {{ t('email.compose.attachments.upload') }}
              </DropdownMenuItem>
              <DropdownMenuItem @select="emit('pickMedia')">
                <Icon name="hugeicons:image-01" class="shrink-0" />
                {{ t('email.compose.attachments.fromLibrary') }}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </span>
      </TooltipTrigger>
      <TooltipContent>{{ t('email.compose.attachments.add') }}</TooltipContent>
    </Tooltip>
  </TooltipProvider>
</template>
