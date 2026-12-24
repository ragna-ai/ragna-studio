<script setup lang="ts">
import { Button } from '~/components/ui/button';
import { Checkbox } from '~/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '~/components/ui/dialog';
import { Spinner } from '~/components/ui/spinner';
import EmailFileName from '~/features/email/components/EmailFileName.vue';
import { useGetWorkspaceMedia } from '~/features/email/composables/useEmailMediaApi';
import { fileIconName } from '~/features/email/lib/file-name';
import { formatFileSize } from '~/features/email/lib/file-size';
import type { MediaListItem } from '~/features/email/types';

// Attach-from-media-library picker.
// No dedicated media-browser component
// exists elsewhere in apps/web to reuse (checked: media has no list UI
// anywhere, only per-feature upload flows), so this is a minimal list
// dialog against the workspace media list endpoint, feeding the existing
// `mediaIds` plumbing on /email/send.

// Props
const props = defineProps<{
  /** Ids already attached, so they render disabled instead of re-added. */
  alreadyAttachedIds: string[];
}>();

const emit = defineEmits<{
  attach: [MediaListItem[]];
}>();

const open = defineModel<boolean>('open', { default: false });

// Composables
const { locale, t } = useI18n();
const { data, isLoading, isLoadingError } = useGetWorkspaceMedia({
  enabled: open,
});

// Refs
const selectedIds = ref<Set<string>>(new Set());

watch(open, (value) => {
  if (!value) selectedIds.value = new Set();
});

// Computed
const items = computed(() => data.value?.media ?? []);
const alreadyAttached = computed(() => new Set(props.alreadyAttachedIds));

// Functions
function toggle(id: string) {
  const next = new Set(selectedIds.value);
  if (next.has(id)) {
    next.delete(id);
  } else {
    next.add(id);
  }
  selectedIds.value = next;
}

function handleAttach() {
  const selected = items.value.filter((item) => selectedIds.value.has(item.id));
  emit('attach', selected);
  open.value = false;
}
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent class="sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>{{ t('email.compose.mediaPicker.title') }}</DialogTitle>
      </DialogHeader>

      <div v-if="isLoading" class="flex justify-center py-8">
        <Spinner />
      </div>
      <p
        v-else-if="isLoadingError"
        role="alert"
        class="py-8 text-center text-small text-destructive"
      >
        {{ t('email.compose.mediaPicker.loadError') }}
      </p>
      <p
        v-else-if="items.length === 0"
        class="py-8 text-center text-small text-muted-foreground"
      >
        {{ t('email.compose.mediaPicker.empty') }}
      </p>
      <ul v-else class="-mx-2 max-h-81 min-w-0 overflow-y-auto">
        <li v-for="item in items" :key="item.id">
          <label
            class="flex h-9 items-center gap-2 rounded-md px-2"
            :class="
              alreadyAttached.has(item.id)
                ? 'text-muted-foreground'
                : 'cursor-pointer hover:bg-surface-subtle'
            "
          >
            <Checkbox
              :model-value="
                selectedIds.has(item.id) || alreadyAttached.has(item.id)
              "
              :disabled="alreadyAttached.has(item.id)"
              @update:model-value="toggle(item.id)"
            />
            <Icon
              :name="fileIconName(item.mimeType)"
              class="size-4 shrink-0 text-icon"
            />
            <EmailFileName :name="item.filename" class="flex-1 text-body" />
            <span class="shrink-0 text-caption text-muted-foreground">
              {{ formatFileSize(item.size, locale) }}
            </span>
          </label>
        </li>
      </ul>

      <DialogFooter>
        <Button variant="outline" @click="open = false">
          {{ t('common.cancel') }}
        </Button>
        <Button :disabled="selectedIds.size === 0" @click="handleAttach">
          {{ t('email.compose.mediaPicker.attach', selectedIds.size) }}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
