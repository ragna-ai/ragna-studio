<script setup lang="ts">
import PickerRow from '~/components/PickerRow.vue';

// Imports

type TriggerKind = 'manual' | 'schedule';

interface TriggerRow {
  key: TriggerKind | 'mail';
  icon: `hugeicons:${string}`;
  isDisabled: boolean;
}

const TRIGGER_ROWS: readonly TriggerRow[] = [
  { key: 'manual', icon: 'hugeicons:play', isDisabled: false },
  { key: 'schedule', icon: 'hugeicons:clock-01', isDisabled: false },
  { key: 'mail', icon: 'hugeicons:mail-01', isDisabled: true },
];

interface Props {
  modelValue?: TriggerKind | null;
  /** Search field above the rows. The new-workflow card turns it off. */
  searchable?: boolean;
}

// Props
withDefaults(defineProps<Props>(), { modelValue: null, searchable: true });

// Emits
const emit = defineEmits<{
  (e: 'select', kind: TriggerKind): void;
}>();

// Composables
const { t } = useI18n();

// Functions
function pick(row: TriggerRow) {
  if (row.key === 'mail') return;
  emit('select', row.key);
}
</script>

<template>
  <Command>
    <CommandInput
      v-if="searchable"
      :placeholder="t('workflow.trigger.picker.search')"
    />
    <CommandList>
      <CommandEmpty>{{ t('workflow.trigger.picker.empty') }}</CommandEmpty>
      <CommandGroup class="flex flex-col gap-0.5">
        <CommandItem
          v-for="row in TRIGGER_ROWS"
          :key="row.key"
          :value="t(`workflow.trigger.kind.${row.key}.title`)"
          :disabled="row.isDisabled"
          class="min-h-11"
          @select="pick(row)"
        >
          <PickerRow
            :title="t(`workflow.trigger.kind.${row.key}.title`)"
            :hint="t(`workflow.trigger.kind.${row.key}.hint`)"
            :selected="row.key === modelValue"
          >
            <template #lead>
              <Icon :name="row.icon" class="size-4 shrink-0 text-icon" />
            </template>
          </PickerRow>
        </CommandItem>
      </CommandGroup>
    </CommandList>
  </Command>
</template>
