import { defineStore } from 'pinia';
import type {
  VideoGenAspectRatio,
  VideoGenResolution,
} from '~/features/video/composables/useVideoGenApi';

export const useVideoGenSettingsStore = defineStore(
  'video-gen-settings',
  () => {
    const modelId = useLocalStorage('video-gen-model-id', '');
    const aspectRatio = useLocalStorage<VideoGenAspectRatio>(
      'video-gen-aspect-ratio',
      '16:9',
    );
    const resolution = useLocalStorage<VideoGenResolution>(
      'video-gen-resolution',
      '720p',
    );
    const duration = useLocalStorage('video-gen-duration', 4);
    const generateAudio = useLocalStorage('video-gen-generate-audio', true);
    // BFL only.
    const draft = useLocalStorage('video-gen-draft', false);
    // Visible "AI generated" badge burn-in. Provider-independent, so no capability gating.
    const visibleWatermark = useLocalStorage(
      'video-gen-visible-watermark',
      false,
    );

    return {
      modelId,
      aspectRatio,
      resolution,
      duration,
      generateAudio,
      draft,
      visibleWatermark,
    };
  },
);
