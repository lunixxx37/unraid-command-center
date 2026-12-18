// Lightweight i18n. English is the source language and the default.
// Usage: t('Disk {name} is hot', { name }) — the English text is the key.
// Additional languages provide dictionaries that map the English text to a translation.
// Missing entries fall back to English, so an untranslated string never breaks the UI.
import { useSyncExternalStore } from 'react';
import { de } from './de';

export type Locale = 'en' | 'de';
export const LOCALES: { value: Locale; label: string }[] = [
  { value: 'en', label: 'English' },
  { value: 'de', label: 'Deutsch' },
];

const DICTS: Record<Locale, Record<string, string>> = { en: {}, de };
const KEY = 'cc.locale';

let current: Locale = ((): Locale => {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'de' || v === 'en' ? v : 'en';
  } catch {
    return 'en';
  }
})();
const listeners = new Set<() => void>();

export function getLocale(): Locale {
  return current;
}

/** BCP 47 tag for Intl formatters. */
export function intlLocale(): string {
  return current === 'de' ? 'de-DE' : 'en-GB';
}

export function setLocale(l: Locale) {
  if (l === current) return;
  current = l;
  try {
    localStorage.setItem(KEY, l);
  } catch {
    /* ignore */
  }
  document.documentElement.lang = l;
  listeners.forEach((f) => f());
}

export function onLocaleChange(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** Re-render when the language changes. Call once near the root (App) and in long-lived memoised components. */
export function useLocale(): Locale {
  return useSyncExternalStore(onLocaleChange, getLocale);
}

/** Translate an English source string. Placeholders: {name}. */
export function t(en: string, vars?: Record<string, string | number | null | undefined>): string {
  const s = current === 'en' ? en : DICTS[current][en] ?? en;
  if (!vars) return s;
  return s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] === undefined || vars[k] === null ? m : String(vars[k])));
}

/** Plural helper: tn(n, '{n} warning', '{n} warnings'). */
export function tn(n: number, one: string, other: string, vars?: Record<string, string | number>): string {
  return t(n === 1 ? one : other, { n, ...vars });
}

if (typeof document !== 'undefined') document.documentElement.lang = current;
