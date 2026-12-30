<script setup lang="ts">
import type { AgentMarkTone } from '@repo/ai/client';
import ToneSwatchGroup from '~/components/ToneSwatchGroup.vue';
import { Button } from '~/components/ui/button';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '~/components/ui/popover';
import {
  CATEGORY_TONE_HEX,
  CATEGORY_TONES,
  findCategoryTone,
} from '~/features/email/lib/categories/category-color';
import type { CategoryTone } from '~/features/email/lib/categories/category-color';

// Props
const props = defineProps<{ color: string; label: string }>();

// Emits
const emit = defineEmits<{ select: [color: string] }>();

// Refs
const isOpen = ref(false);

// Composables
const labelId = useId();

// Computed
const tone = computed(() => findCategoryTone(props.color));

// Functions
function isCategoryTone(value: AgentMarkTone): value is CategoryTone {
  return CATEGORY_TONES.some((candidate) => candidate === value);
}

function handleSelect(selected: AgentMarkTone) {
  isOpen.value = false;
  if (!isCategoryTone(selected) || selected === tone.value) return;
  emit('select', CATEGORY_TONE_HEX[selected]);
}
</script>

<template>
  <Popover v-model:open="isOpen">
    <PopoverTrigger as-child>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        :aria-label="props.label"
      >
        <span
          class="size-2.5 rounded-full"
          :style="{ backgroundColor: props.color }"
        />
      </Button>
    </PopoverTrigger>
    <PopoverContent
      align="start"
      :side-offset="6"
      class="w-auto"
      :aria-labelledby="labelId"
    >
      <span :id="labelId" class="sr-only">{{ props.label }}</span>
      <ToneSwatchGroup
        :model-value="tone"
        :tones="CATEGORY_TONES"
        :ariaLabelledby="labelId"
        @update:model-value="handleSelect"
      />
    </PopoverContent>
  </Popover>
</template>
