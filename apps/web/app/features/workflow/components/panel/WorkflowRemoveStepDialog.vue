<script setup lang="ts">
import { buttonVariants } from '~/components/ui/button';

// Imports

interface Props {
  conditionName: string;
  /** Names of the steps on the condition's No branch that go with it. */
  branchStepNames: readonly string[];
}

// Props
const props = defineProps<Props>();

// Emits
const emit = defineEmits<{ (e: 'confirm'): void }>();

// Refs
const open = defineModel<boolean>('open', { required: true });

// Composables
const { t } = useI18n();

// Computed
const quotedNames = computed(() =>
  props.branchStepNames
    .map((name) => t('workflow.remove.quotedName', { name }))
    .join(', '),
);
</script>

<template>
  <AlertDialog v-model:open="open">
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>
          {{ t('workflow.remove.title', { name: conditionName }) }}
        </AlertDialogTitle>
        <AlertDialogDescription>
          {{
            t(
              'workflow.remove.description',
              { names: quotedNames },
              branchStepNames.length,
            )
          }}
        </AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel>{{ t('common.cancel') }}</AlertDialogCancel>
        <AlertDialogAction
          :class="buttonVariants({ variant: 'destructive' })"
          @click="emit('confirm')"
        >
          {{ t('workflow.remove.confirm') }}
        </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
</template>
