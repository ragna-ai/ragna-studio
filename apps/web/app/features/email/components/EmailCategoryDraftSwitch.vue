<script setup lang="ts">
import { Label } from '~/components/ui/label';
import { Switch } from '~/components/ui/switch';

// Props
const props = defineProps<{
  /** Replaces the visible label as the accessible name. */
  ariaName?: string;
}>();

// Models
const isOn = defineModel<boolean>({ required: true });

// Composables
const { t } = useI18n();
const switchId = useId();
</script>

<template>
  <div class="flex shrink-0 items-center gap-2">
    <Label :for="switchId" class="text-small font-normal text-muted-foreground">
      {{ t('email.settings.categories.draftReplies') }}
    </Label>
    <Switch :id="switchId" v-model="isOn" :aria-label="props.ariaName" />
  </div>
</template>
