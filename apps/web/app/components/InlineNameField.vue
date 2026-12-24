<script setup lang="ts">
import { useForm } from '@tanstack/vue-form';
import { z } from 'zod';

// Inline click-to-edit name, used as the editable page title (workflow
// editor, dataset detail, document editor). Emits `save` only when the
// submitted name actually changed.

// Props
// Named `label` (not `ariaLabel`): a prop whose camelCase form matches a
// native `aria-*` attribute never receives kebab-case `aria-label` bindings
// in Volar's checking — the binding is absorbed as the plain HTML attribute.
const props = defineProps<{ label: string }>();

// Emits
const emit = defineEmits<{ save: [] }>();

// Refs
const name = defineModel<string>('name', { required: true });
const formRef = useTemplateRef('formRef');

// Composables
const { t } = useI18n();
const { isEditing, open, close, commit } = useInlineEdit({
  editorRef: formRef,
  submit: () => form.handleSubmit(),
});

// Functions
const nameSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, { message: t('common.nameRequired') }),
});

const form = useForm({
  defaultValues: { name: name.value },
  validators: { onChange: nameSchema },
  onSubmit: ({ value }) => {
    close();
    if (value.name === name.value) {
      return;
    }
    name.value = value.name;
    emit('save');
  },
});

function startEditing() {
  form.setFieldValue('name', name.value);
  void open();
}
</script>

<template>
  <h1 class="truncate text-sm font-semibold">
    <form
      v-if="isEditing"
      ref="formRef"
      @submit.prevent.stop="form.handleSubmit"
    >
      <form.Field name="name">
        <template v-slot="{ field, state }">
          <Input
            :id="field.name"
            autofocus
            :aria-label="props.label"
            autocomplete="off"
            size="sm"
            class="px-2 py-0 text-sm font-semibold"
            :model-value="state.value"
            @update:model-value="(v) => field.handleChange(String(v))"
            @blur="
              () => {
                field.handleBlur();
                commit();
              }
            "
          />
          <FormFieldInfo :field="field" />
        </template>
      </form.Field>
    </form>
    <button
      v-else
      type="button"
      class="block max-w-full truncate text-left"
      @click="startEditing"
    >
      {{ name }}
    </button>
  </h1>
</template>
