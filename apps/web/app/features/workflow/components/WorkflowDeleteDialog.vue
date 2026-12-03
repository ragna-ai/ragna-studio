<script setup lang="ts">
import { buttonVariants } from '~/components/ui/button';

// Imports

interface Props {
  name: string;
  /** Unknown until the runs are loaded. */
  runCount?: number;
}

// Props
defineProps<Props>();

// Emits
const emit = defineEmits<{ (e: 'confirm'): void }>();

// Refs
const open = defineModel<boolean>('open', { required: true });

// Composables
const { t } = useI18n();
</script>

<template>
  <AlertDialog v-model:open="open">
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>
          {{ t('workflow.delete.title', { name }) }}
        </AlertDialogTitle>
        <AlertDialogDescription>
          {{
            runCount === undefined
              ? t('workflow.delete.descriptionUnknown')
              : t('workflow.delete.description', { count: runCount }, runCount)
          }}
        </AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel>{{ t('common.cancel') }}</AlertDialogCancel>
        <AlertDialogAction
          :class="buttonVariants({ variant: 'destructive' })"
          @click="emit('confirm')"
        >
          {{ t('workflow.delete.confirm') }}
        </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
</template>
