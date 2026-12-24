<script setup lang="ts">
import { Button } from '~/components/ui/button';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '~/components/ui/empty';

// Props
const props = defineProps<{
  icon: `hugeicons:${string}`;
  title: string;
  description?: string;
  actionLabel?: string;
}>();

// Emits
const emit = defineEmits<{ action: [] }>();
</script>

<template>
  <div class="flex min-h-0 flex-1 items-center justify-center overflow-y-auto">
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon" class="mb-3">
          <Icon :name="props.icon" />
        </EmptyMedia>
        <EmptyTitle class="font-semibold wrap-anywhere">
          {{ props.title }}
        </EmptyTitle>
        <EmptyDescription v-if="props.description">
          {{ props.description }}
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent v-if="props.actionLabel">
        <Button
          type="button"
          variant="outline"
          size="sm"
          @click="emit('action')"
        >
          {{ props.actionLabel }}
        </Button>
      </EmptyContent>
    </Empty>
  </div>
</template>
