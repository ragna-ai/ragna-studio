<script setup lang="ts">
import type { PrimitiveProps } from 'reka-ui';
import type { HTMLAttributes } from 'vue';
import type { BadgeVariants } from '.';
import { reactiveOmit } from '@vueuse/core';
import { Primitive } from 'reka-ui';
import { computed } from 'vue';
import { cn } from '@/lib/utils';
import Spinner from '../spinner/Spinner.vue';
import { badgeDotClasses, badgeSpinnerClasses, badgeVariants } from '.';

const props = defineProps<
  PrimitiveProps & {
    variant?: BadgeVariants['variant'];
    /** `sm` is the compact status badge of dense lists and chips. */
    size?: BadgeVariants['size'];
    class?: HTMLAttributes['class'];
    /** Shows a status dot before the text. */
    dot?: boolean;
    /** Shows a spinner before the text, instead of the dot. */
    loading?: boolean;
  }
>();

const delegatedProps = reactiveOmit(props, 'class', 'dot', 'loading', 'size');
const variantKey = computed(() => props.variant ?? 'default');
</script>

<template>
  <Primitive
    data-slot="badge"
    :class="cn(badgeVariants({ variant, size }), props.class)"
    v-bind="delegatedProps"
  >
    <Spinner
      v-if="loading"
      aria-hidden="true"
      :class="cn('size-3 text-current', badgeSpinnerClasses[variantKey])"
    />
    <span
      v-else-if="dot"
      aria-hidden="true"
      :class="
        cn(
          'size-1.5 shrink-0 rounded-full bg-current',
          badgeDotClasses[variantKey],
        )
      "
    />
    <slot />
  </Primitive>
</template>
