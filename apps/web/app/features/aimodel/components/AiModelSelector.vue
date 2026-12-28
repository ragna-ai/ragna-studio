<script setup lang="ts">
import type { HTMLAttributes } from 'vue';
import { useGetAllAiModels } from '~/features/aimodel/composables/useAiModelList';
import { formatAiModelLabel } from '~/features/aimodel/lib/ai-model-label';

interface AiModelOption {
  id: string;
  provider: string;
  model: string;
  modality: string;
  displayName: string;
}

interface Props {
  /** Only models with this modality are listed. */
  modality?: string;
  class?: HTMLAttributes['class'];
  invalid?: boolean;
  disabled?: boolean;
  /** Id of the trigger, so a `<Label for>` names the select. */
  id?: string;
}

// Props
const props = withDefaults(defineProps<Props>(), {
  modality: 'text',
});

const modelValue = defineModel<string>();

// Composables
const { data, isError } = useGetAllAiModels();

// Computed
const models = computed<AiModelOption[]>(
  () =>
    data.value?.models.filter(
      (model: AiModelOption) => model.modality === props.modality,
    ) ?? [],
);
</script>

<template>
  <div>
    <p v-if="isError" class="text-sm text-destructive">
      {{ $t('aimodel.selector.loadError') }}
    </p>
    <Select v-else v-model="modelValue" :disabled="disabled">
      <SelectTrigger
        :id="id"
        :class="props.class"
        :aria-invalid="invalid || undefined"
      >
        <SelectValue :placeholder="$t('aimodel.selector.placeholder')" />
      </SelectTrigger>
      <SelectContent>
        <SelectItem v-for="model in models" :key="model.id" :value="model.id">
          {{ formatAiModelLabel(model) }}
        </SelectItem>
      </SelectContent>
    </Select>
  </div>
</template>
