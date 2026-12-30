<script setup lang="ts">
import { VueQueryDevtools } from '@tanstack/vue-query-devtools';
import 'vue-sonner/style.css';
import { Toaster } from '~/components/ui/sonner';
</script>

<template>
  <ErrorAlert />
  <ConfirmDialog />
  <NuxtRouteAnnouncer />
  <NuxtLoadingIndicator />
  <NuxtLayout>
    <NuxtPage />
  </NuxtLayout>
  <!-- Outside the layouts: a layout change would drop an open toast. -->
  <Toaster position="top-center" />
  <VueQueryDevtools />
</template>
