<script setup lang="ts">
import { Button } from '~/components/ui/button';
import { Spinner } from '~/components/ui/spinner';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '~/components/ui/tooltip';
import EmailFileName from '~/features/email/components/EmailFileName.vue';
import { fileIconName } from '~/features/email/lib/file-name';
import { formatFileSize } from '~/features/email/lib/file-size';

// Props
const props = withDefaults(
  defineProps<{
    name: string;
    size: number;
    mimeType: string;
    action: 'remove' | 'download';
    busy?: boolean;
  }>(),
  { busy: false },
);

// Emits
const emit = defineEmits<{ action: [] }>();

// Composables
const { locale, t } = useI18n();

// Computed
const actionLabel = computed(() =>
  props.action === 'remove'
    ? t('email.compose.attachments.remove', { name: props.name })
    : t('email.attachments.download', { name: props.name }),
);
const actionIcon = computed(() =>
  props.action === 'remove' ? 'hugeicons:cancel-01' : 'hugeicons:download-01',
);
</script>

<template>
  <li
    class="flex h-8 max-w-full min-w-0 items-center gap-1.5 rounded-md border bg-background pr-1 pl-2"
  >
    <Icon
      :name="fileIconName(props.mimeType)"
      class="size-4 shrink-0 text-icon"
    />
    <TooltipProvider :delay-duration="300">
      <Tooltip>
        <TooltipTrigger as-child>
          <EmailFileName :name="props.name" class="max-w-60 text-small" />
        </TooltipTrigger>
        <TooltipContent class="max-w-80 wrap-anywhere">
          {{ props.name }}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
    <span class="shrink-0 text-caption text-muted-foreground">
      {{ formatFileSize(props.size, locale) }}
    </span>
    <Button
      type="button"
      variant="ghost"
      size="icon-xs"
      :disabled="props.busy"
      :aria-label="actionLabel"
      @click="emit('action')"
    >
      <Spinner v-if="props.busy" class="size-3.5" />
      <Icon v-else :name="actionIcon" />
    </Button>
  </li>
</template>
