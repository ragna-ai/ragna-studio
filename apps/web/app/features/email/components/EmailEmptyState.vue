<script setup lang="ts">
import type { HTMLAttributes } from 'vue';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '~/components/ui/empty';
import { Spinner } from '~/components/ui/spinner';

// Props
const props = defineProps<{
  icon: `hugeicons:${string}` | 'spinner';
  title: string;
  description?: string;
  /** The title's element where the state is the page's content. */
  headingTag?: 'h1' | 'h2';
  class?: HTMLAttributes['class'];
}>();
</script>

<template>
  <div
    class="flex h-full min-h-0 flex-1 items-center justify-center overflow-y-auto"
  >
    <Empty :class="props.class">
      <EmptyHeader>
        <EmptyMedia variant="icon" class="mb-3">
          <Spinner v-if="props.icon === 'spinner'" class="size-4" />
          <Icon v-else :name="props.icon" />
        </EmptyMedia>
        <EmptyTitle class="font-semibold wrap-anywhere">
          <component :is="props.headingTag ?? 'span'">
            {{ props.title }}
          </component>
        </EmptyTitle>
        <EmptyDescription v-if="props.description">
          {{ props.description }}
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent v-if="$slots.actions">
        <slot name="actions" />
      </EmptyContent>
    </Empty>
  </div>
</template>
