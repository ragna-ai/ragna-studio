<script setup lang="ts">
import { Button } from '~/components/ui/button';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '~/components/ui/tooltip';
import type { EmailIntegrationId } from '~/features/email/types';

// Props
const props = defineProps<{ integrationId: EmailIntegrationId }>();

// Composables
const { t } = useI18n();
</script>

<template>
  <div class="flex h-10 shrink-0 items-center justify-between border-b px-4">
    <p class="truncate text-caption text-muted-foreground">
      {{ t('email.search.scope') }}
    </p>
    <TooltipProvider :delay-duration="300">
      <Tooltip>
        <TooltipTrigger as-child>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            class="text-icon"
            :aria-label="t('email.sidebar.searchHintLabel')"
          >
            <Icon name="hugeicons:help-circle" class="size-4" />
          </Button>
        </TooltipTrigger>
        <TooltipContent side="bottom">
          {{ t(`email.sidebar.searchHint.${props.integrationId}`) }}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  </div>
</template>
