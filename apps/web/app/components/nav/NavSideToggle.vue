<script setup lang="ts">
import { Button } from '~/components/ui/button';

const navSidebarStore = useNavSidebarStore();
</script>

<template>
  <Button
    variant="ghost"
    size="icon-sm"
    class="text-icon"
    :title="$t('nav.collapseSidebar')"
    :aria-label="$t('nav.collapseSidebar')"
    @click="navSidebarStore.toggleExpanded()"
  >
    <Icon name="hugeicons:sidebar-left" class="size-4" />
  </Button>
</template>
