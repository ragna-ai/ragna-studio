/** The bare code `en` formats US-style. */
export function useFormatLocale() {
  const { locale, localeProperties } = useI18n();
  return computed(() => localeProperties.value.language ?? locale.value);
}
