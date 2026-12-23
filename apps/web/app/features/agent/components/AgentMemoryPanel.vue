<script setup lang="ts">
import { AGENT_MEMORY_MAX_LENGTH } from '@repo/utils/field-schemas';
import MarkdownEditorField from '~/components/editor/MarkdownEditorField.vue';

type AgentMemoryPanelProps = {
  loading: boolean;
  readonly?: boolean;
};

// Props
withDefaults(defineProps<AgentMemoryPanelProps>(), { readonly: false });

// Refs
const content = defineModel<string>({ required: true });

// Composables
const { n, t } = useI18n();

// Computed
const isOverLimit = computed(
  () => content.value.length > AGENT_MEMORY_MAX_LENGTH,
);
</script>

<template>
  <div v-if="loading" class="flex items-center justify-center py-12">
    <Spinner />
  </div>
  <div v-else class="flex min-h-80 flex-col">
    <MarkdownEditorField
      v-model="content"
      :readonly="readonly"
      :invalid="isOverLimit"
      :max-length="AGENT_MEMORY_MAX_LENGTH"
      aria-labelledby="agent-memory-label"
      :placeholder="t('agent.upsert.memoryPlaceholder')"
      :panel-title="t('agent.upsert.memoryLabel')"
      class="min-h-60"
    >
      <template #label>
        <Label id="agent-memory-label" class="block text-sm font-medium">
          {{ t('agent.upsert.memoryLabel') }}
        </Label>
      </template>
    </MarkdownEditorField>
    <p v-if="isOverLimit" role="alert" class="text-small text-destructive">
      {{ t('common.maxLength', { max: n(AGENT_MEMORY_MAX_LENGTH) }) }}
    </p>
  </div>
</template>
