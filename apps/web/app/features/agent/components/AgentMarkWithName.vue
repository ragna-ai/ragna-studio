<script setup lang="ts">
import AgentMark from '~/features/agent/components/AgentMark.vue';
import type { AgentMarkSize } from '~/features/agent/components/AgentMark.vue';

interface Props {
  agentId?: string;
  name: string;
  icon?: string | null;
  tone?: string | null;
  imageUrl?: string | null;
  size?: AgentMarkSize;
}

// Props
const props = withDefaults(defineProps<Props>(), { size: 28 });
</script>

<template>
  <TooltipProvider :delay-duration="300">
    <Tooltip>
      <TooltipTrigger as-child>
        <span
          class="relative z-10 flex shrink-0"
          role="img"
          :aria-label="props.name"
        >
          <AgentMark
            :agent-id="props.agentId"
            :icon="props.icon"
            :tone="props.tone"
            :image-url="props.imageUrl"
            :size="props.size"
          />
        </span>
      </TooltipTrigger>
      <TooltipContent>{{ props.name }}</TooltipContent>
    </Tooltip>
  </TooltipProvider>
</template>
