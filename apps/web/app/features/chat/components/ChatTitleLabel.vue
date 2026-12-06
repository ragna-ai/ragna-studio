<script setup lang="ts">
import { usePreferredReducedMotion } from '@vueuse/core';
import { Shimmer } from '~/components/ai-elements/shimmer';

// Props
interface Props {
  label: string;
  isPending: boolean;
}

defineProps<Props>();

// Composables
const prefersReducedMotion = usePreferredReducedMotion();

// Computed
const isMotionReduced = computed(() => prefersReducedMotion.value === 'reduce');
</script>

<template>
  <template v-if="isMotionReduced">{{ label }}</template>
  <Transition
    v-else
    mode="out-in"
    enter-active-class="transition duration-200 ease-out"
    enter-from-class="opacity-0 blur-xs"
    enter-to-class="opacity-100 blur-none"
  >
    <Shimmer v-if="isPending" key="pending" as="span">{{ label }}</Shimmer>
    <span v-else :key="label">{{ label }}</span>
  </Transition>
</template>
