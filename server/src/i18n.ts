// Server-side text localisation. English is the default; German is optional.
// Server-generated texts (source reasons, alerts, notifications, event titles) follow the
// `language` setting at the moment they are created. Source labels and rule/metric names are
// evaluated lazily, so they follow a language switch immediately.
import { settings, onSettingsChange } from './core/settings.js';

export type Lang = 'en' | 'de';

export function lang(): Lang {
  try {
    return settings().language === 'de' ? 'de' : 'en';
  } catch {
    return 'en';
  }
}

/** Locale for number and date formatting in server-generated texts. */
export function locale(): string {
  return lang() === 'de' ? 'de-DE' : 'en-US';
}

/** Pick the English or German variant and fill {placeholders}. */
export function L(en: string, de: string, vars?: Record<string, string | number | null | undefined>): string {
  const s = lang() === 'de' ? de : en;
  if (!vars) return s;
  return s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] === undefined || vars[k] === null ? m : String(vars[k])));
}

const langListeners: (() => void)[] = [];
let lastLang: Lang | null = null;

/**
 * Runs `fn` whenever the language setting changes. Used to refresh texts that are set once
 * (e.g. permanent "unavailable" reasons of data sources).
 */
export function onLanguageChange(fn: () => void) {
  if (lastLang === null) {
    lastLang = lang();
    onSettingsChange(() => {
      const l = lang();
      if (l === lastLang) return;
      lastLang = l;
      for (const f of langListeners) {
        try {
          f();
        } catch (e) {
          console.error('[i18n] language change handler failed', e);
        }
      }
    });
  }
  langListeners.push(fn);
}
