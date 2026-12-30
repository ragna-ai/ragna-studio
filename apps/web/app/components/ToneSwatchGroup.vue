<script setup lang="ts">
import { AGENT_MARK_TONES } from '@repo/ai/client';
import type { AgentMarkTone } from '@repo/ai/client';
import { TONE_CLASS } from '~/lib/tone';
import { cn } from '~/lib/utils';

// Props
const props = withDefaults(
  defineProps<{
    ariaLabelledby: string;
    /** Undefined selects no swatch. */
    modelValue: AgentMarkTone | undefined;
    tones?: readonly AgentMarkTone[];
  }>(),
  { tones: () => AGENT_MARK_TONES },
);

// Emits
const emit = defineEmits<{ 'update:modelValue': [AgentMarkTone] }>();

// Composables
const { t } = useI18n();
</script>

<template>
  <div role="radiogroup" :aria-labelledby="ariaLabelledby" class="flex gap-2">
    <button
      v-for="option in props.tones"
      :key="option"
      type="button"
      role="radio"
      :aria-checked="option === props.modelValue"
      :aria-label="t(`agent.mark.tones.${option}`)"
      :data-tone="option"
      :class="
        cn(
          'flex size-6 shrink-0 items-center justify-center rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
          TONE_CLASS[option],
          option === props.modelValue &&
            'ring-2 ring-foreground ring-offset-2 ring-offset-background',
        )
      "
      @click="emit('update:modelValue', option)"
    >
      <span class="size-3 rounded-full bg-current" aria-hidden="true" />
    </button>
  </div>
</template>
