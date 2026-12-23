<script setup lang="ts">
import { WORKFLOW_DESCRIPTION_MAX_LENGTH } from '@repo/utils/field-schemas';
import { useForm } from '@tanstack/vue-form';
import { z } from 'zod';
import {
  fieldMessageId,
  isFieldErrorVisible,
} from '~/components/form/field-error';
import { useCreateWorkflow } from '~/features/workflow/composables/useWorkflowApi';
import { createWorkflowNode } from '~/features/workflow/lib/default-node';

// Refs
const open = defineModel<boolean>('open', { default: false });

// Composables
const { isPending, mutateAsync: createWorkflow } = useCreateWorkflow();
const { n, t } = useI18n();

const workflowCreateSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, { message: t('workflow.create.nameRequired') })
    .max(255),
  description: z
    .string()
    .trim()
    .max(WORKFLOW_DESCRIPTION_MAX_LENGTH, {
      message: t('common.maxLength', {
        max: n(WORKFLOW_DESCRIPTION_MAX_LENGTH),
      }),
    }),
});

const form = useForm({
  defaultValues: { name: '', description: '' },
  validators: { onChange: workflowCreateSchema },
  onSubmit: async ({ value }) => {
    // Every workflow needs exactly one trigger before it can be published.
    // The editor asks which one it should be.
    const triggerNode = createWorkflowNode('trigger', { x: 0, y: 0 }, t);
    const description = value.description.trim();
    const response = await createWorkflow({
      name: value.name.trim(),
      description: description || undefined,
      definition: { nodes: [triggerNode], edges: [] },
    });
    open.value = false;
    await navigateTo({
      path: `/workflow/${response.workflow.id}`,
      query: { new: '1' },
    });
  },
});

const submissionAttempts = form.useStore((state) => state.submissionAttempts);

// Hooks
watch(open, (isOpen) => {
  if (isOpen) {
    form.reset();
  }
});
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent :show-close-button="false">
      <DialogHeader>
        <DialogTitle>{{ t('workflow.create.title') }}</DialogTitle>
        <DialogDescription>{{
          t('workflow.create.subtitle')
        }}</DialogDescription>
      </DialogHeader>

      <form
        class="flex flex-col gap-4"
        @submit.prevent.stop="form.handleSubmit"
      >
        <form.Field name="name">
          <template v-slot="{ field, state }">
            <div class="flex flex-col gap-1.5">
              <Label :for="field.name" class="leading-5">{{
                t('common.name')
              }}</Label>
              <Input
                :id="field.name"
                autofocus
                :model-value="state.value"
                autocomplete="off"
                @update:model-value="(v) => field.handleChange(String(v))"
                @blur="field.handleBlur"
              />
              <FormFieldInfo :field="field" class="-mt-2" />
            </div>
          </template>
        </form.Field>

        <form.Field name="description">
          <template v-slot="{ field, state }">
            <div class="flex flex-col gap-1.5">
              <Label :for="field.name" class="leading-5">{{
                t('workflow.create.descriptionLabel')
              }}</Label>
              <Textarea
                :id="field.name"
                class="h-20 resize-none"
                :model-value="state.value"
                :placeholder="t('workflow.create.descriptionPlaceholder')"
                :aria-invalid="
                  isFieldErrorVisible(field, submissionAttempts) || undefined
                "
                :aria-describedby="fieldMessageId(field)"
                @update:model-value="(v) => field.handleChange(String(v))"
                @blur="field.handleBlur"
              />
              <FormFieldInfo
                :field="field"
                class="-mt-2"
                :hint="t('workflow.create.descriptionHint')"
              />
            </div>
          </template>
        </form.Field>

        <DialogFooter>
          <Button type="button" variant="outline" @click="open = false">
            {{ t('common.cancel') }}
          </Button>
          <Button type="submit" :disabled="isPending" :loading="isPending">
            {{ t('common.create') }}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
