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
    /** Only for a toggle. */
    pressed?: boolean;
  }>(),
  { iconClass: undefined, pressed: undefined },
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
          size="icon-xs"
          class="text-icon"
          :aria-label="props.label"
          :aria-pressed="props.pressed"
          @click="emit('select')"
        >
          <Icon :name="props.icon" class="size-3.5" :class="props.iconClass" />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{{ props.label }}</TooltipContent>
    </Tooltip>
  </TooltipProvider>
</template>
