<script setup lang="ts">
// Imports
import { Badge } from '~/components/ui/badge';
import { Button } from '~/components/ui/button';
import { Spinner } from '~/components/ui/spinner';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '~/components/ui/tooltip';
import type { SocialPostMedia } from '~/features/social/composables/useSocialPostApi';
import { cn } from '~/lib/utils';

// Props
const props = withDefaults(
  defineProps<{
    size: 'sm' | 'md';
    kind: 'image' | 'add' | 'empty';
    media?: SocialPostMedia;
    editable?: boolean;
    isRemoving?: boolean;
  }>(),
  { media: undefined, editable: false, isRemoving: false },
);

// Emits
const emit = defineEmits<{
  edit: [mediaId: string];
  remove: [mediaId: string];
  add: [];
}>();

// Composables
const { t } = useI18n();

// Computed
const tileClass = computed(() =>
  cn(
    'relative shrink-0 overflow-hidden rounded-md',
    props.size === 'sm' ? 'size-10' : 'size-24',
  ),
);
const isGif = computed(() => props.media?.mimeType === 'image/gif');
</script>

<template>
  <TooltipProvider v-if="kind === 'add'">
    <Tooltip>
      <TooltipTrigger as-child>
        <Button
          type="button"
          variant="outline"
          :aria-label="t('social.media.addTooltip')"
          :class="cn(tileClass, 'border-dashed border-border-strong text-icon')"
          @click="emit('add')"
        >
          <Icon name="hugeicons:image-add-01" class="size-4.5" />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{{ t('social.media.addTooltip') }}</TooltipContent>
    </Tooltip>
  </TooltipProvider>

  <div
    v-else-if="kind === 'empty'"
    :class="cn(tileClass, 'flex items-center justify-center bg-muted')"
  >
    <Icon name="hugeicons:text-align-left" class="size-4 text-icon" />
  </div>

  <div v-else-if="media" :class="cn(tileClass, 'group border')">
    <img
      :src="media.imageUrl"
      :alt="media.altText ?? ''"
      loading="lazy"
      class="size-full object-cover"
    />

    <Badge v-if="isGif" variant="secondary" class="absolute bottom-1 left-1">
      {{ t('social.media.gif') }}
    </Badge>

    <div
      v-if="editable && !isRemoving"
      class="absolute inset-0 flex items-start justify-end gap-1 bg-overlay p-1 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100"
    >
      <Button
        type="button"
        size="icon-xs"
        variant="outline"
        :aria-label="t('social.media.edit')"
        leading-icon="hugeicons:pencil-edit-02"
        @click="emit('edit', media.id)"
      />
      <Button
        type="button"
        size="icon-xs"
        variant="outline"
        :aria-label="t('social.media.remove')"
        leading-icon="hugeicons:cancel-01"
        @click="emit('remove', media.id)"
      />
    </div>

    <div
      v-if="isRemoving"
      class="absolute inset-0 flex items-center justify-center bg-overlay"
    >
      <Spinner class="size-5 text-primary-foreground" />
    </div>
  </div>
</template>
