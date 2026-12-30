<script setup lang="ts">
import ImageGenForm from '~/features/image/components/ImageGenForm.vue';
import ImageGenGrid from '~/features/image/components/ImageGenGrid.vue';
import { useGetGenImages } from '~/features/image/composables/useImageGenApi';

// Composables
const { t } = useI18n();
useHead({
  title: t('imagen.title'),
});

// Shared by the grid and the reference picker. No pager yet, so ask for a high limit.
const { data: genImageData, isError: isGenImagesError } = useGetGenImages({
  limit: 100,
});
const genImages = computed(() => genImageData.value?.genImages ?? []);

// Refs
const imageGenFormRef = useTemplateRef('imageGenFormRef');
</script>

<template>
  <PagePanel>
    <div class="h-full w-full overflow-y-auto">
      <div class="mx-auto flex w-full max-w-4xl flex-col gap-8 p-4">
        <ImageGenForm ref="imageGenFormRef" :gen-images="genImages" />
        <ImageGenGrid
          :gen-images="genImages"
          :is-error="isGenImagesError"
          @reuse="(settings) => imageGenFormRef?.applyReusedSettings(settings)"
        />
      </div>
    </div>
  </PagePanel>
</template>
