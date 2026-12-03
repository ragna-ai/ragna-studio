<script setup lang="ts">
import SidePanelLayout from '~/components/SidePanelLayout.vue';

// Imports

export interface WorkflowSettingsValue {
  name: string;
  description: string;
}

interface Props {
  name: string;
  description: string;
  isSaving: boolean;
}

// Props
const props = defineProps<Props>();

// Emits
const emit = defineEmits<{
  (e: 'save', value: WorkflowSettingsValue): void;
}>();

// Refs
const nameDraft = ref(props.name);
const descriptionDraft = ref(props.description);
const nameFieldId = useId();
const descriptionFieldId = useId();
const formId = useId();

// Composables
const { t } = useI18n();

// Computed
const trimmedName = computed(() => nameDraft.value.trim());
const trimmedDescription = computed(() => descriptionDraft.value.trim());
const hasChanges = computed(
  () =>
    trimmedName.value !== props.name ||
    trimmedDescription.value !== props.description,
);
const canSave = computed(() => trimmedName.value !== '' && hasChanges.value);

// Functions
function save() {
  if (!canSave.value) {
    return;
  }
  emit('save', {
    name: trimmedName.value,
    description: trimmedDescription.value,
  });
}
</script>

<template>
  <SidePanelLayout :title="t('workflow.editor.settingsTitle')">
    <template #meta>{{ name }}</template>

    <form :id="formId" class="flex flex-col gap-6" @submit.prevent="save">
      <div class="space-y-2">
        <Label :for="nameFieldId">{{ t('common.name') }}</Label>
        <Input
          :id="nameFieldId"
          v-model="nameDraft"
          autocomplete="off"
          :aria-invalid="trimmedName === ''"
        />
      </div>
      <div class="space-y-2">
        <Label :for="descriptionFieldId">{{ t('common.description') }}</Label>
        <Textarea
          :id="descriptionFieldId"
          v-model="descriptionDraft"
          class="min-h-24"
          :placeholder="t('common.descriptionPlaceholder')"
        />
      </div>
    </form>

    <template #footer>
      <Button
        type="submit"
        :form="formId"
        class="ml-auto"
        :disabled="!canSave"
        :loading="isSaving"
      >
        {{ t('common.save') }}
      </Button>
    </template>
  </SidePanelLayout>
</template>
