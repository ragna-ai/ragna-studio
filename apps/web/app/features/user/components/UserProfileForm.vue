<script setup lang="ts">
import { MailIcon, UserIcon } from '@lucide/vue';
import { userNameSchema } from '@repo/utils/field-schemas';
import { useForm } from '@tanstack/vue-form';
import { z } from 'zod';
import { useUpdateUserProfile } from '~/features/user/composables/useUserProfileApi';
import { translatedNameSchema } from '~/lib/translated-name-schema';
import UserAvatar from './UserAvatar.vue';

// Props
const props = defineProps<{
  name: string;
  email: string;
}>();

// Refs

// Composables
const { isPending, mutate } = useUpdateUserProfile();
const { t } = useI18n();

// Functions
const updateSchema = z.object({
  name: translatedNameSchema(userNameSchema, t),
  email: z.email({
    message: t('user.validation.emailInvalid'),
  }),
});

const form = useForm({
  defaultValues: {
    name: props.name,
    email: props.email,
  },
  validators: {
    onChange: updateSchema,
  },
  onSubmit: ({ value }) => mutate({ name: value.name.trim() }),
});
</script>

<template>
  <form @submit.prevent.stop="form.handleSubmit">
    <div>
      <p class="mb-2 block text-sm font-medium">
        {{ $t('user.profile.avatar') }}
      </p>
      <div class="flex flex-row items-center justify-between">
        <UserAvatar :user-name="props.name" class="size-16" />
        <Button type="button" variant="outline">{{
          $t('user.profile.change')
        }}</Button>
      </div>
    </div>

    <Separator class="my-4" />

    <form.Field name="name">
      <template v-slot="{ field, state }">
        <div>
          <Label class="mb-2 block text-sm font-medium" :for="field.name">
            {{ $t('common.name') }}
          </Label>
          <InputGroup>
            <InputGroupAddon>
              <UserIcon class="text-muted-foreground" />
            </InputGroupAddon>
            <InputGroupInput
              :id="field.name"
              :model-value="state.value"
              @update:model-value="
                (v: string | number) => field.handleChange(String(v))
              "
              @blur="field.handleBlur"
            />
          </InputGroup>
          <FormFieldInfo :field="field" />
        </div>
      </template>
    </form.Field>

    <Separator class="my-4" />

    <form.Field name="email">
      <template v-slot="{ field, state }">
        <div>
          <Label class="mb-2 block text-sm font-medium" :for="field.name">
            {{ $t('user.profile.email') }}
          </Label>
          <InputGroup>
            <InputGroupAddon>
              <MailIcon class="text-muted-foreground" />
            </InputGroupAddon>
            <InputGroupInput
              :id="field.name"
              disabled
              :model-value="state.value"
            />
          </InputGroup>
        </div>
      </template>
    </form.Field>

    <Separator class="my-4" />

    <Button type="submit" :disabled="isPending">
      {{ $t('common.save') }}
    </Button>
  </form>
</template>
