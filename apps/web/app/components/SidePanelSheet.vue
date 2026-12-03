<script setup lang="ts">
// Imports

interface SidePanelSheetProps {
  /** The accessible name of the panel; also the visible title unless the `title` slot replaces it. */
  title: string;
  size?: 'default' | 'lg';
  modal?: boolean;
}

// Props
withDefaults(defineProps<SidePanelSheetProps>(), {
  size: 'default',
  modal: true,
});

// Refs
const open = defineModel<boolean>('open', { required: true });

// Composables
const slots = useSlots();

// Computed
const hasTabs = computed(() => !!slots.tabs);
const hasFooter = computed(() => !!slots.footer);

// Functions
// A non-modal sheet leaves the page usable: a click outside must not close it.
function keepOpenOnOutsideInteraction(event: Event, isModal: boolean) {
  if (!isModal) {
    event.preventDefault();
  }
}
</script>

<template>
  <Sheet v-model:open="open" :modal="modal">
    <SheetContent
      side="right"
      :size="size"
      class="gap-0 p-0"
      :aria-describedby="undefined"
      @interact-outside="keepOpenOnOutsideInteraction($event, modal)"
    >
      <SheetHeader :class="{ 'border-b-0': hasTabs }">
        <slot name="header-start" />
        <div class="flex min-w-0 flex-1 flex-col">
          <SheetTitle :class="{ 'sr-only': $slots.title }">{{
            title
          }}</SheetTitle>
          <slot name="title" />
          <p
            v-if="$slots.meta"
            class="truncate text-caption text-muted-foreground"
          >
            <slot name="meta" />
          </p>
        </div>
        <template #actions>
          <slot name="header-end" />
        </template>
      </SheetHeader>
      <slot name="tabs" />
      <div class="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto p-6">
        <slot />
      </div>
      <SheetFooter v-if="hasFooter">
        <slot name="footer" />
      </SheetFooter>
    </SheetContent>
  </Sheet>
</template>
