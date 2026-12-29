<script setup lang="ts">
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from '~/components/ui/alert';
import { Button } from '~/components/ui/button';

// Props
interface Props {
  /** Names the text that was changed elsewhere. */
  title: string;
  /** False when the record takes no edits any more: only loading is left. */
  isReplaceable: boolean;
  /** True while an agent run keeps the record read-only. */
  isLocked?: boolean;
  isKeepDisabled?: boolean;
  isKeeping?: boolean;
}
const props = defineProps<Props>();

// Emits
const emit = defineEmits<{
  loadCurrent: [];
  keepMine: [];
}>();

// Refs
const alertRef = useTemplateRef('alertRef');

// Composables
const { t } = useI18n();
const { confirm, whenClosed } = useConfirmDialog();

// Computed
const message = computed(() => {
  if (!props.isReplaceable) {
    return t('common.editConflict.notDraftMessage');
  }
  return props.isLocked
    ? t('common.editConflict.lockedMessage')
    : t('common.editConflict.message');
});

// Functions
/** Asks first, because the typed text can't be brought back. */
async function handleLoadCurrent() {
  const isConfirmed = await confirm({
    title: t('common.editConflict.confirmTitle'),
    message: t('common.editConflict.confirmMessage'),
    confirmLabel: t('common.editConflict.loadCurrent'),
    cancelLabel: t('common.editConflict.confirmCancel'),
    variant: 'destructive',
  });
  if (!isConfirmed) {
    return;
  }
  // The parent moves the focus to the text, which the closing dialog would take back.
  await whenClosed();
  emit('loadCurrent');
}

function focus() {
  alertRef.value?.$el.focus();
}

defineExpose({ focus });
</script>

<template>
  <Alert
    ref="alertRef"
    variant="warning"
    tabindex="-1"
    class="outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
  >
    <Icon data-slot="alert-icon" name="hugeicons:alert-02" />
    <AlertTitle class="line-clamp-none">{{ title }}</AlertTitle>
    <AlertDescription>{{ message }}</AlertDescription>
    <AlertAction
      class="col-start-2 row-span-1 row-start-3 mt-3 ml-0 flex flex-wrap gap-2 self-auto"
    >
      <Button
        variant="outline"
        size="sm"
        :disabled="isKeeping"
        @click="handleLoadCurrent"
      >
        {{ t('common.editConflict.loadCurrent') }}
      </Button>
      <Button
        v-if="isReplaceable"
        variant="outline"
        size="sm"
        :loading="isKeeping"
        :disabled="isKeeping || isLocked || isKeepDisabled"
        @click="emit('keepMine')"
      >
        {{ t('common.editConflict.keepMine') }}
      </Button>
    </AlertAction>
  </Alert>
</template>
