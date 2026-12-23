<script setup lang="ts">
import { VueQueryDevtools } from '@tanstack/vue-query-devtools';
import 'vue-sonner/style.css';
import { Toaster } from '~/components/ui/sonner';
</script>

<template>
  <!--
  <NuxtPwaManifest />
  -->
  <ErrorAlert />
  <ConfirmDialog />
  <NuxtRouteAnnouncer />
  <NuxtLoadingIndicator />
  <NuxtLayout>
    <NuxtPage />
  </NuxtLayout>
  <!-- Outside the layouts: an open toast would be lost when the layout changes. -->
  <Toaster position="top-center" />
  <VueQueryDevtools />
</template>
