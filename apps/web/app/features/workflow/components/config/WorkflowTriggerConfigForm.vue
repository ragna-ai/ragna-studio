<script setup lang="ts">
import type {
  CronWeekday,
  ScheduleFields,
  ScheduleRepeats,
  TriggerConfig,
  WorkflowNode,
} from '@repo/workflow';
import {
  buildScheduleCron,
  DEFAULT_SCHEDULE_FIELDS,
  getNextCronOccurrences,
  parseScheduleCron,
  SCHEDULE_REPEATS,
} from '@repo/workflow';
import WorkflowTriggerList from '~/features/workflow/components/trigger/WorkflowTriggerList.vue';
import { cn } from '~/lib/utils';
import { createTriggerConfig } from '~/features/workflow/lib/trigger-defaults';
import { WEEKDAY_DISPLAY_ORDER } from '~/features/workflow/lib/trigger-words';

// Imports

type TriggerNode = Extract<WorkflowNode, { type: 'trigger' }>;
type ScheduleConfig = Extract<TriggerConfig, { kind: 'schedule' }>;
type TriggerKind = TriggerConfig['kind'];
type RepeatsChoice = ScheduleRepeats | 'custom';

const NEXT_RUN_COUNT = 3;
const MAX_DAY_OF_MONTH = 28;
const DAYS_OF_MONTH = Array.from({ length: MAX_DAY_OF_MONTH }, (_, i) => i + 1);
const LAST_DAY = 'last';
const timezoneOptions = Intl.supportedValuesOf('timeZone');
const TRIGGER_ICON: Record<TriggerKind, `hugeicons:${string}`> = {
  manual: 'hugeicons:play',
  schedule: 'hugeicons:clock-01',
};

// Props
// The panel only renders this form when node.type === 'trigger'.
const props = defineProps<{
  node: TriggerNode;
  /** The workflow's author can't run it any more, so no scheduled runs start. */
  schedulePaused?: boolean;
}>();

// Refs
const isPickerOpen = ref(false);
// Fields the cron doesn't keep for the current repeat pattern (the time of
// "every hour", the days of "every day"), so switching back finds them again.
const fields = ref<ScheduleFields>(seedFields(props.node.data.config));

// Composables
const { t } = useI18n();
const formatLocale = useFormatLocale();

// Computed
const config = computed(() => props.node.data.config);
const schedule = computed(() =>
  config.value.kind === 'schedule' ? config.value : null,
);
const repeats = computed<RepeatsChoice>(() =>
  schedule.value ? parseScheduleCron(schedule.value.cron).repeats : 'day',
);
const hasTime = computed(
  () => repeats.value !== 'hour' && repeats.value !== 'custom',
);
const dayOfMonthValue = computed(() => String(fields.value.dayOfMonth));

const nextOccurrences = computed(() => {
  if (!schedule.value || props.schedulePaused) return [];
  try {
    return getNextCronOccurrences(
      schedule.value.cron,
      schedule.value.timezone,
      NEXT_RUN_COUNT,
    );
  } catch {
    return [];
  }
});
const occurrenceFormatter = computed(
  () =>
    new Intl.DateTimeFormat(formatLocale.value, {
      hourCycle: 'h23',
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: schedule.value?.timezone,
    }),
);

// Functions
function seedFields(current: TriggerConfig): ScheduleFields {
  if (current.kind !== 'schedule') return { ...DEFAULT_SCHEDULE_FIELDS };
  const { time, weekdays, dayOfMonth } = parseScheduleCron(current.cron);
  return { time, weekdays, dayOfMonth };
}

function writeSchedule(
  nextRepeats: ScheduleRepeats,
  nextFields: ScheduleFields,
) {
  if (!schedule.value) return;
  fields.value = nextFields;
  const nextConfig: ScheduleConfig = {
    ...schedule.value,
    cron: buildScheduleCron(nextRepeats, nextFields),
  };
  props.node.data.config = nextConfig;
}

function setRepeats(value: unknown) {
  const choice = SCHEDULE_REPEATS.find((candidate) => candidate === value);
  if (choice) writeSchedule(choice, fields.value);
}

function setTime(time: string | number) {
  if (repeats.value === 'custom') return;
  writeSchedule(repeats.value, { ...fields.value, time: String(time) });
}

function setDayOfMonth(value: unknown) {
  if (repeats.value === 'custom') return;
  const dayOfMonth = value === LAST_DAY ? LAST_DAY : Number(value);
  writeSchedule(repeats.value, { ...fields.value, dayOfMonth });
}

function isWeekdayOn(day: CronWeekday): boolean {
  return fields.value.weekdays.includes(day);
}

function toggleWeekday(day: CronWeekday, isOn: boolean) {
  const weekdays = isOn
    ? [...fields.value.weekdays, day]
    : fields.value.weekdays.filter((current) => current !== day);
  if (weekdays.length === 0) return;
  writeSchedule('week', { ...fields.value, weekdays });
}

function setTimezone(value: unknown) {
  if (!schedule.value || typeof value !== 'string') return;
  props.node.data.config = { ...schedule.value, timezone: value };
}

function pickTrigger(kind: TriggerKind) {
  isPickerOpen.value = false;
  if (kind === config.value.kind) return;
  fields.value = { ...DEFAULT_SCHEDULE_FIELDS };
  props.node.data.config = createTriggerConfig(kind);
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <div class="flex flex-col gap-2">
      <Label>{{ t('workflow.trigger.starts') }}</Label>
      <div class="flex items-center gap-3 rounded-md border px-3 py-2.5">
        <span
          class="flex size-8 shrink-0 items-center justify-center rounded-md bg-primary"
        >
          <Icon
            :name="TRIGGER_ICON[config.kind]"
            class="size-4 text-primary-foreground"
          />
        </span>
        <span class="flex min-w-0 flex-1 flex-col">
          <span class="truncate text-body font-medium">{{
            t(`workflow.trigger.kind.${config.kind}.title`)
          }}</span>
          <span class="truncate text-small text-muted-foreground">{{
            t(`workflow.trigger.kind.${config.kind}.hint`)
          }}</span>
        </span>
        <Popover v-model:open="isPickerOpen">
          <PopoverTrigger as-child>
            <Button variant="outline" size="sm">{{
              t('workflow.trigger.change')
            }}</Button>
          </PopoverTrigger>
          <PopoverContent
            align="end"
            :side-offset="4"
            class="z-60 w-90 overflow-hidden p-0"
          >
            <WorkflowTriggerList
              :model-value="config.kind"
              @select="pickTrigger"
            />
          </PopoverContent>
        </Popover>
      </div>
    </div>

    <template v-if="schedule">
      <Alert v-if="schedulePaused" variant="warning">
        <Icon data-slot="alert-icon" name="hugeicons:alert-02" />
        <AlertTitle>{{ t('workflow.trigger.paused.title') }}</AlertTitle>
        <AlertDescription>{{
          t('workflow.trigger.paused.description')
        }}</AlertDescription>
      </Alert>

      <div class="flex flex-col gap-2">
        <Label>{{ t('workflow.trigger.repeats.label') }}</Label>
        <Select :model-value="repeats" @update:model-value="setRepeats">
          <SelectTrigger class="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem
              v-for="choice in SCHEDULE_REPEATS"
              :key="choice"
              :value="choice"
            >
              {{ t(`workflow.trigger.repeats.${choice}`) }}
            </SelectItem>
            <SelectItem v-if="repeats === 'custom'" value="custom" disabled>
              {{ t('workflow.trigger.repeats.custom') }}
            </SelectItem>
          </SelectContent>
        </Select>
        <p v-if="repeats === 'custom'" class="text-small text-muted-foreground">
          {{ t('workflow.trigger.customHint') }}
        </p>
      </div>

      <div v-if="repeats === 'week'" class="flex flex-col gap-2">
        <Label>{{ t('workflow.trigger.on') }}</Label>
        <div class="grid grid-cols-7 gap-1.5">
          <Toggle
            v-for="day in WEEKDAY_DISPLAY_ORDER"
            :key="day"
            variant="outline"
            class="w-full"
            :model-value="isWeekdayOn(day)"
            :aria-label="t(`workflow.trigger.weekdayLong.${day}`)"
            @update:model-value="toggleWeekday(day, $event)"
          >
            {{ t(`workflow.trigger.weekdayShort.${day}`) }}
          </Toggle>
        </div>
      </div>

      <div v-if="repeats === 'month'" class="flex flex-col gap-2">
        <Label>{{ t('workflow.trigger.dayOfMonth') }}</Label>
        <Select
          :model-value="dayOfMonthValue"
          @update:model-value="setDayOfMonth"
        >
          <SelectTrigger class="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent class="max-h-64">
            <SelectItem
              v-for="day in DAYS_OF_MONTH"
              :key="day"
              :value="String(day)"
            >
              {{ day }}
            </SelectItem>
            <SelectItem :value="LAST_DAY">{{
              t('workflow.trigger.lastDay')
            }}</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div :class="cn('grid gap-3', hasTime && 'grid-cols-2')">
        <div v-if="hasTime" class="flex flex-col gap-2">
          <Label>{{ t('workflow.trigger.time') }}</Label>
          <Input
            type="time"
            :model-value="fields.time"
            @update:model-value="setTime"
          />
        </div>
        <div class="flex min-w-0 flex-1 flex-col gap-2">
          <Label>{{ t('workflow.trigger.timezone') }}</Label>
          <Select
            :model-value="schedule.timezone"
            @update:model-value="setTimezone"
          >
            <SelectTrigger class="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent class="max-h-64">
              <SelectItem
                v-for="timezoneOption in timezoneOptions"
                :key="timezoneOption"
                :value="timezoneOption"
              >
                {{ timezoneOption }}
              </SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <div v-if="nextOccurrences.length" class="flex flex-col gap-2">
        <Label>{{ t('workflow.trigger.nextRuns') }}</Label>
        <ul class="flex flex-col gap-1 text-small text-muted-foreground">
          <li
            v-for="occurrence in nextOccurrences"
            :key="occurrence.toISOString()"
          >
            {{ occurrenceFormatter.format(occurrence) }}
          </li>
        </ul>
      </div>
    </template>
  </div>
</template>
