const DAY_SECONDS = 86400;
const RELATIVE_UNITS: { name: Intl.RelativeTimeFormatUnit; seconds: number }[] =
  [
    { name: 'week', seconds: 7 * 86400 },
    { name: 'day', seconds: 86400 },
    { name: 'hour', seconds: 3600 },
    { name: 'minute', seconds: 60 },
  ];

export function useDateTimeFormat() {
  const formatLocale = useFormatLocale();

  const dateTimeFormatter = computed(
    () =>
      new Intl.DateTimeFormat(formatLocale.value, {
        dateStyle: 'medium',
        timeStyle: 'short',
      }),
  );

  const shortDateTimeFormatter = computed(
    () =>
      new Intl.DateTimeFormat(formatLocale.value, {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      }),
  );

  const shortDateTimeWithYearFormatter = computed(
    () =>
      new Intl.DateTimeFormat(formatLocale.value, {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }),
  );

  const dateFormatter = computed(
    () =>
      new Intl.DateTimeFormat(formatLocale.value, {
        dateStyle: 'medium',
      }),
  );

  const shortDateFormatter = computed(
    () =>
      new Intl.DateTimeFormat(formatLocale.value, {
        day: 'numeric',
        month: 'short',
      }),
  );

  const shortDateWithYearFormatter = computed(
    () =>
      new Intl.DateTimeFormat(formatLocale.value, {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }),
  );

  const relativeFormatter = computed(
    () =>
      new Intl.RelativeTimeFormat(formatLocale.value, {
        numeric: 'auto',
        style: 'short',
      }),
  );

  function formatDateTime(isoDate: string | Date) {
    return dateTimeFormatter.value.format(new Date(isoDate));
  }

  /** Day, month and time like "2 Dec, 09:14"; the year is added when it isn't the current one. */
  function formatShortDateTime(isoDate: string | Date) {
    const date = new Date(isoDate);
    const isCurrentYear = date.getFullYear() === new Date().getFullYear();
    const formatter = isCurrentYear
      ? shortDateTimeFormatter.value
      : shortDateTimeWithYearFormatter.value;
    return formatter.format(date);
  }

  /** Day and month like "16 Oct"; the year is added when it isn't the current one. */
  function formatShortDate(isoDate: string | Date) {
    const date = new Date(isoDate);
    const isCurrentYear = date.getFullYear() === new Date().getFullYear();
    const formatter = isCurrentYear
      ? shortDateFormatter.value
      : shortDateWithYearFormatter.value;
    return formatter.format(date);
  }

  /** Date-only (no time), for due dates and other day-granularity fields. */
  function formatDate(isoDate: string | Date) {
    return dateFormatter.value.format(new Date(isoDate));
  }

  /** "5 min. ago" within a day, "yesterday", then a short date like "10 Nov". */
  function formatRelative(isoDate: string | Date) {
    const date = new Date(isoDate);
    const elapsedSeconds = (date.getTime() - Date.now()) / 1000;
    const ageSeconds = Math.abs(elapsedSeconds);
    if (ageSeconds >= 2 * DAY_SECONDS) {
      return shortDateFormatter.value.format(date);
    }
    const unit = RELATIVE_UNITS.find(
      (candidate) => ageSeconds >= candidate.seconds,
    );
    if (!unit) {
      return relativeFormatter.value.format(0, 'second');
    }
    return relativeFormatter.value.format(
      Math.round(elapsedSeconds / unit.seconds),
      unit.name,
    );
  }

  return {
    formatDateTime,
    formatShortDateTime,
    formatShortDate,
    formatDate,
    formatRelative,
  };
}
