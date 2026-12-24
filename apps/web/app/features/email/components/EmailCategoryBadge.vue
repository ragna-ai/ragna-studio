<script setup lang="ts">
import { Badge } from '~/components/ui/badge';
import type { EmailCategory } from '~/features/email/types';

// Props
const props = defineProps<{ category: EmailCategory }>();
</script>

<template>
  <Badge
    as="span"
    variant="outline"
    class="h-5.5 gap-1.5 rounded-sm px-1.75 py-0 text-caption font-normal text-chip-foreground"
  >
    <span
      aria-hidden="true"
      class="size-1.5 shrink-0 rounded-full"
      :style="{ backgroundColor: props.category.color }"
    />
    {{ props.category.name }}
  </Badge>
</template>
