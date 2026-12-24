<script setup lang="ts">
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '~/components/ui/tooltip';

/** A mail nav row that filters the list. `SidebarItem` is its route-link sibling. */
interface EmailNavRowProps {
  label: string;
  active: boolean;
  collapsed: boolean;
  /** Shown on the rail as a dot on the icon, and read out with the label. */
  railNotice?: string;
}

const props = withDefaults(defineProps<EmailNavRowProps>(), {
  railNotice: undefined,
});

const emit = defineEmits<{ select: [] }>();

const railLabel = computed(() =>
  props.railNotice ? `${props.label}, ${props.railNotice}` : props.label,
);
</script>

<template>
  <li>
    <TooltipProvider :delay-duration="300">
      <Tooltip :disabled="!props.collapsed">
        <TooltipTrigger as-child>
          <button
            type="button"
            class="sidebar-row"
            :class="{ 'sidebar-row-active': props.active }"
            :aria-current="props.active ? 'true' : undefined"
            :aria-label="props.collapsed ? railLabel : undefined"
            @click="emit('select')"
          >
            <span class="relative flex w-4.5 shrink-0 justify-center">
              <slot name="icon" />
              <span
                v-if="props.collapsed && props.railNotice"
                aria-hidden="true"
                class="absolute -top-px left-3.25 size-1.75 rounded-full bg-agent ring-[1.5px] ring-surface-subtle"
              />
            </span>
            <template v-if="!props.collapsed">
              <span class="min-w-0 truncate">{{ props.label }}</span>
              <span class="ml-auto flex shrink-0">
                <slot name="trailing" />
              </span>
            </template>
          </button>
        </TooltipTrigger>
        <TooltipContent side="right">{{ railLabel }}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  </li>
</template>
