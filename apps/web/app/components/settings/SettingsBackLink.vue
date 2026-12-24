<script setup lang="ts">
import { readReturnPath } from '~/lib/settings-return-path';

const returnPath = ref('/');

onMounted(() => {
  returnPath.value = readReturnPath();
});
</script>

<template>
  <div class="flex h-topbar items-center">
    <NuxtLinkLocale :to="returnPath" class="sidebar-row">
      <Icon name="hugeicons:arrow-left-02" class="sidebar-row-icon" />
      {{ $t('settings.backToApp') }}
    </NuxtLinkLocale>
  </div>
</template>
