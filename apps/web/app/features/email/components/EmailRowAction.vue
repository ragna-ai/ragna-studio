<script setup lang="ts">
import { Button } from '~/components/ui/button';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '~/components/ui/tooltip';

// Props
const props = withDefaults(
  defineProps<{
    /** Both the tooltip and the accessible name. */
    label: string;
    icon: `hugeicons:${string}`;
    iconClass?: string;
    size?: 'icon-xs' | 'icon-sm';
  }>(),
  { iconClass: undefined, size: 'icon-xs' },
);

// Emits
const emit = defineEmits<{ select: [] }>();
</script>

<template>
  <TooltipProvider :delay-duration="300">
    <Tooltip ignore-non-keyboard-focus>
      <TooltipTrigger as-child>
        <Button
          type="button"
          variant="ghost"
          :size="props.size"
          class="text-icon"
          :aria-label="props.label"
          @click="emit('select')"
        >
          <Icon
            :name="props.icon"
            :class="[
              props.size === 'icon-sm' ? 'size-4' : 'size-3.5',
              props.iconClass,
            ]"
          />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{{ props.label }}</TooltipContent>
    </Tooltip>
  </TooltipProvider>
</template>
