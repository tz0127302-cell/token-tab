export const LOCALES = ['en', 'zh-Hans'] as const;
export type Locale = (typeof LOCALES)[number];

export const LOCALE_KEY = 'token-tab.locale';

export interface LocaleStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function isLocale(value: string | null | undefined): value is Locale {
  return value === 'en' || value === 'zh-Hans';
}

/** The preferred browser language (the first tag) decides the default. zh, zh-CN, zh-Hans, and zh-Hant all open in Simplified Chinese. */
export function localeFromLanguages(languages: readonly string[]): Locale {
  const preferred = languages.map((language) => language.trim()).find((language) => language.length > 0) ?? '';
  return preferred.toLowerCase().startsWith('zh') ? 'zh-Hans' : 'en';
}

export function readSavedLocale(storage: Pick<LocaleStorage, 'getItem'>): Locale | null {
  const saved = storage.getItem(LOCALE_KEY);
  return isLocale(saved) ? saved : null;
}

/** A saved choice wins. Otherwise follow the browser, and fall back to English. */
export function resolveLocale(saved: string | null, languages: readonly string[]): Locale {
  if (isLocale(saved)) return saved;
  return localeFromLanguages(languages);
}

export function writeLocale(storage: LocaleStorage, locale: Locale): void {
  storage.setItem(LOCALE_KEY, locale);
}
