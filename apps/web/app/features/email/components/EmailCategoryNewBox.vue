<script setup lang="ts">
import { Button } from '~/components/ui/button';
import { Input } from '~/components/ui/input';
import { Textarea } from '~/components/ui/textarea';
import EmailCategoryColorPicker from '~/features/email/components/EmailCategoryColorPicker.vue';
import EmailCategoryDraftSwitch from '~/features/email/components/EmailCategoryDraftSwitch.vue';
import EmailCategoryNameProblem from '~/features/email/components/EmailCategoryNameProblem.vue';
import { useCreateEmailCategory } from '~/features/email/composables/useEmailCategoryApi';
import { DEFAULT_CATEGORY_COLOR } from '~/features/email/lib/categories/category-color';
import {
  CATEGORY_NAME_MAX_LENGTH,
  findCategoryNameProblem,
} from '~/features/email/lib/categories/category-name';
import type { CategoryNameProblem } from '~/features/email/lib/categories/category-name';

// Props
const props = defineProps<{ usedNames: readonly string[] }>();

// Emits
const emit = defineEmits<{ created: [categoryId: string]; cancel: [] }>();

// Refs
const name = ref('');
const description = ref('');
const color = ref(DEFAULT_CATEGORY_COLOR);
const autoDraft = ref(false);
const problem = ref<CategoryNameProblem | null>(null);
const formRef = useTemplateRef<HTMLFormElement>('formRef');

// Composables
const { t } = useI18n();
const nameErrorId = useId();
const { mutate: createCategory, isPending } = useCreateEmailCategory();

// Functions
function focusName() {
  formRef.value?.querySelector('input')?.focus();
}

/** A running request can't be taken back, so the box stays until it is answered. */
function handleCancel() {
  if (isPending.value) return;
  emit('cancel');
}

function handleSubmit() {
  if (isPending.value) return;
  problem.value = findCategoryNameProblem(name.value, props.usedNames);
  if (problem.value) {
    focusName();
    return;
  }
  createCategory(
    {
      name: name.value.trim(),
      description: description.value,
      color: color.value,
      autoDraft: autoDraft.value,
    },
    {
      onSuccess: ({ category }) => emit('created', category.id),
      // The loading button drops the focus, and Escape needs it inside the box.
      onError: focusName,
    },
  );
}

// Hooks
onMounted(focusName);
</script>

<template>
  <!-- Escape in the colour popover never gets here: the popover is portalled. -->
  <li
    class="rounded-lg border bg-background p-3.75"
    @keydown.esc="handleCancel"
  >
    <form ref="formRef" novalidate @submit.prevent="handleSubmit">
      <div class="flex h-7 items-center gap-2">
        <div class="flex min-w-0 flex-1 items-center gap-1">
          <EmailCategoryColorPicker
            :color="color"
            :label="t('email.settings.categories.changeColor')"
            @select="(selected) => (color = selected)"
          />
          <Input
            v-model="name"
            size="sm"
            class="w-60 min-w-0"
            autocomplete="off"
            :maxlength="CATEGORY_NAME_MAX_LENGTH"
            :aria-label="t('email.settings.categories.nameLabel')"
            :aria-invalid="problem ? true : undefined"
            :aria-describedby="problem ? nameErrorId : undefined"
            @input="problem = null"
          />
        </div>
        <EmailCategoryDraftSwitch v-model="autoDraft" />
      </div>
      <EmailCategoryNameProblem
        v-if="problem"
        :id="nameErrorId"
        :problem="problem"
        class="mt-1.5 pl-8"
      />
      <Textarea
        v-model="description"
        class="mt-3"
        :placeholder="t('email.settings.categories.descriptionPlaceholder')"
        :aria-label="t('email.settings.categories.descriptionLabel')"
      />
      <div class="mt-3 flex justify-end gap-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          :disabled="isPending"
          @click="handleCancel"
        >
          {{ t('common.cancel') }}
        </Button>
        <Button type="submit" size="sm" :loading="isPending">
          {{ t('email.settings.categories.add') }}
        </Button>
      </div>
    </form>
  </li>
</template>
