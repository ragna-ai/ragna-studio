import * as z from 'zod';

/** Codes match the web app's i18n locales. */
export const USER_LOCALES = ['en', 'de'] as const;

export const userLocaleSchema = z.enum(USER_LOCALES);

export type UserLocale = z.infer<typeof userLocaleSchema>;

export const DEFAULT_USER_LOCALE: UserLocale = 'de';
