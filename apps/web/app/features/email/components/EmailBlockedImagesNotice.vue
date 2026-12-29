<script setup lang="ts">
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from '~/components/ui/alert';
import { Button } from '~/components/ui/button';

// Emits
const emit = defineEmits<{
  load: [];
}>();

// Composables
const { t } = useI18n();
</script>

<template>
  <Alert>
    <Icon data-slot="alert-icon" name="hugeicons:image-not-found-01" />
    <AlertTitle>{{ t('email.content.blockedImages.title') }}</AlertTitle>
    <AlertDescription>
      {{ t('email.content.blockedImages.description') }}
    </AlertDescription>
    <AlertAction>
      <Button variant="outline" size="sm" @click="emit('load')">
        {{ t('email.content.blockedImages.load') }}
      </Button>
    </AlertAction>
  </Alert>
</template>
