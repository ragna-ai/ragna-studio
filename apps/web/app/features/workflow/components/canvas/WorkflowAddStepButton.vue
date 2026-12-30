<script setup lang="ts">
import type { FlowInsertTarget } from '@repo/workflow';
import { ADD_STEP_OPTIONS } from '~/features/workflow/components/canvas/add-step-options';
import type { AddStepOption } from '~/features/workflow/components/canvas/add-step-options';
import type { AddStepPayload } from '~/features/workflow/components/canvas/canvas-types';

// Imports

interface Props {
  target: FlowInsertTarget;
  /** Says where the step goes, so each "+" has its own name. */
  label: string;
}

// Props
const props = defineProps<Props>();

// Emits
const emit = defineEmits<{
  (e: 'add-step', payload: AddStepPayload): void;
}>();

// Refs
const isOpen = ref(false);

// Composables
const { t } = useI18n();

// Functions
function pick(option: AddStepOption) {
  if (!option.type) return;
  isOpen.value = false;
  emit('add-step', { target: props.target, type: option.type });
}
</script>

<template>
  <Popover v-model:open="isOpen">
    <PopoverTrigger as-child>
      <Button
        variant="outline"
        size="icon-2xs"
        class="nodrag nopan rounded-full"
        :aria-label="label"
      >
        <Icon name="hugeicons:plus-sign" class="size-3" />
      </Button>
    </PopoverTrigger>
    <PopoverContent
      align="center"
      :side-offset="4"
      class="z-60 w-90 overflow-hidden p-0"
    >
      <Command>
        <CommandInput :placeholder="t('workflow.addStep.search')" />
        <CommandList>
          <CommandEmpty>{{ t('workflow.addStep.empty') }}</CommandEmpty>
          <CommandGroup class="flex flex-col gap-0.5">
            <CommandItem
              v-for="option in ADD_STEP_OPTIONS"
              :key="option.key"
              :value="t(`workflow.addStep.${option.key}.title`)"
              :disabled="!option.type"
              @select="pick(option)"
            >
              <PickerRow
                :title="t(`workflow.addStep.${option.key}.title`)"
                :hint="t(`workflow.addStep.${option.key}.hint`)"
              >
                <template #lead>
                  <Icon :name="option.icon" class="size-4 shrink-0 text-icon" />
                </template>
              </PickerRow>
            </CommandItem>
          </CommandGroup>
        </CommandList>
      </Command>
    </PopoverContent>
  </Popover>
</template>
