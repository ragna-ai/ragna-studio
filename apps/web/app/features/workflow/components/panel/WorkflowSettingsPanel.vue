<script setup lang="ts">
import SidePanelSheet from '~/components/SidePanelSheet.vue';

// Imports

interface Props {
  name: string;
  description: string;
}

// Props
const props = defineProps<Props>();

// Emits
const emit = defineEmits<{
  (e: 'save', value: { name: string; description: string }): void;
  (e: 'close'): void;
}>();

// Refs
// Local drafts so a blur can revert an empty name and diff against the
// saved values before emitting.
const nameDraft = ref(props.name);
const descriptionDraft = ref(props.description);
const nameFieldId = useId();
const descriptionFieldId = useId();

// Composables
const { t } = useI18n();

// Functions
function commitName() {
  const trimmedName = nameDraft.value.trim();
  if (trimmedName === '') {
    nameDraft.value = props.name;
    return;
  }
  nameDraft.value = trimmedName;
  emitIfChanged();
}

function commitDescription() {
  descriptionDraft.value = descriptionDraft.value.trim();
  emitIfChanged();
}

function emitIfChanged() {
  if (
    nameDraft.value === props.name &&
    descriptionDraft.value === props.description
  ) {
    return;
  }
  emit('save', { name: nameDraft.value, description: descriptionDraft.value });
}
</script>

<template>
  <SidePanelSheet
    :open="true"
    :modal="false"
    :title="t('workflow.editor.settingsTitle')"
    @update:open="(isOpen) => !isOpen && emit('close')"
  >
    <template #meta>{{ name }}</template>

    <div class="space-y-2">
      <Label :for="nameFieldId">{{ t('common.name') }}</Label>
      <Input :id="nameFieldId" v-model="nameDraft" @blur="commitName" />
    </div>
    <div class="space-y-2">
      <Label :for="descriptionFieldId">{{ t('common.description') }}</Label>
      <Textarea
        :id="descriptionFieldId"
        v-model="descriptionDraft"
        class="min-h-24"
        :placeholder="t('common.descriptionPlaceholder')"
        @blur="commitDescription"
      />
    </div>
  </SidePanelSheet>
</template>
