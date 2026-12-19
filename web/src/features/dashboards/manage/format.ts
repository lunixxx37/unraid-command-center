// Time and label helpers of the management screen and view mode (spec §3.1, §3.2, §4).
import { intlLocale, t, tn } from '@/i18n';
import * as f from '@/lib/format';
import { getPreset } from '../model/presets';
import type { DashboardDoc, DashboardPrefs } from '../model/types';

const DAY = 86_400_000;

function startOfDay(ts: number): number {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

const shortDate = (ts: number) => new Intl.DateTimeFormat(intlLocale(), { day: 'numeric', month: 'short' }).format(ts);

/** "2 min ago" within the hour, "today 16:02", "yesterday", otherwise "12 Dec". */
export function when(ts: number | null | undefined, now = Date.now()): string {
  if (!f.isNum(ts)) return f.DASH;
  if (now - ts < 3_600_000 && now >= ts) return f.relative(ts, now);
  const today = startOfDay(now);
  if (ts >= today) return t('today {time}', { time: f.timeShort(ts) });
  if (ts >= today - DAY) return t('yesterday');
  return shortDate(ts);
}

/** Clock time for "saved 16:02" / "last change 16:02"; a date is added when it was not today. */
export function clockOrDate(ts: number | null | undefined, now = Date.now()): string {
  if (!f.isNum(ts)) return f.DASH;
  if (ts >= startOfDay(now)) return f.timeShort(ts);
  return `${shortDate(ts)} ${f.timeShort(ts)}`;
}

/** Last edit of a dashboard: the later of the saved version and the stored draft. */
export function lastEdit(m: { savedAt: number; draftAt: number | null }): number {
  return Math.max(m.savedAt, m.draftAt ?? 0);
}

/** Preset name of a design (proper names stay English, §15); own presets by their name. */
export function themeName(doc: DashboardDoc, prefs?: DashboardPrefs | null): string {
  const id = doc.design.preset;
  const builtin = getPreset(id);
  if (builtin) return builtin.name;
  const own = prefs?.customPresets.find((p) => `custom:${p.id}` === id || p.id === id);
  return own?.name ?? t('Custom theme');
}

export const widgetsLabel = (n: number) => tn(n, '{n} widget', '{n} widgets');
export const sectionsLabel = (n: number) => tn(n, '{n} section', '{n} sections');

/** Devices with a custom layout (Desktop always exists). */
export function customDevices(doc: DashboardDoc): ('tablet' | 'mobile')[] {
  const out: ('tablet' | 'mobile')[] = [];
  if (doc.layouts.tablet) out.push('tablet');
  if (doc.layouts.mobile) out.push('mobile');
  return out;
}
